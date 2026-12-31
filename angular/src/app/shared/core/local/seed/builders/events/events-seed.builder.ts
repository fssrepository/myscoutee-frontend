import { isSlotParentRecord } from '../../../source/repositories/events/event-record-index';
import { generatedSlotSourceId, mapEventSlots } from '../../../common/event-slots';
import { UiDateUtils } from '@fssrepository/myscoutee-components';

import type { ActivityEventRecordCollection } from '../../../source/entity/events/event.entity';
import { environment } from '../../../../../../../environments/environment';
import { APP_STATIC_DATA } from '../../../../common/app-static-data';
import { SeedEventBuilder } from './event-seed.builder';
import { SeedPricingBuilder } from '../payments/pricing-seed.builder';
import { UserAffinityBuilder } from '../../../../base/builders/accounts/user-affinity.builder';
import { DEMO_MEMBERS, DEMO_MEMBERS_BY_ID } from '../accounts/demo-members';
import { SeedUserBuilder } from '../accounts/user-seed.builder';
import { SEED_SCHEDULE_REFERENCE_DATE } from '../../seed-constants';
import type * as ContractTypes from '../../../../contracts';
import { ActivityUtils } from '../../../../base/activity-utils';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import type { ActivityEventSeedItem, ActivityHostingSeedItem, ActivityInvitationSeedItem } from '../../entity';
import type { LocationCoordinates } from '../../../../contracts/accounts/workspace-user.interface';
import {
  ActivityEventDetailDTO,
  type ActivityEventRecord,
  type ActivityEventRepositoryItemType
} from '../../../../contracts/common/activity.interface';
import { demoEventPlaceholder, demoEventPlaceholderUrl } from '../media/demo-image-pool';
import { tournamentCurrentStageFromSubEvents } from '../../../../common/tournament-group-count';

const LIFECYCLE_STATUS = new Map<string, ActivityEventRecord['status']>([
  ['h1', 'UR'], ['e13', 'B'], ['e2', 'D'], ['e14', 'I']
]);

function buildCheckoutDemoPolicies(): ContractTypes.EventPolicyDTO[] {
  return [
    {
      id: 'policy-checkin-window',
      title: 'Check-in window',
      description: 'Arrive within the first 15 minutes of the selected slot so the organizer can release late spots.',
      required: true
    },
    {
      id: 'policy-cancellation',
      title: 'Cancellation',
      description: 'Paid extras are refundable only until 24 hours before the selected slot starts.',
      required: true
    },
    {
      id: 'policy-media',
      title: 'Photos & recap',
      description: 'A private recap may be shared with attendees after the event.',
      required: false
    }
  ];
}

function buildCheckoutDemoPricing(
  basePrice: number,
  slotTemplates: readonly ContractTypes.EventSlotTemplateDTO[] = []
): ContractTypes.PricingConfig {
  const pricing = SeedPricingBuilder.createSamplePricingConfig(slotTemplates.length > 0 ? 'hybrid' : 'fixed');
  pricing.enabled = true;
  pricing.basePrice = basePrice;
  pricing.minPrice = Math.max(0, basePrice - 12);
  pricing.maxPrice = basePrice + 48;
  pricing.currency = 'USD';
  pricing.chargeType = 'per_attendee';
  pricing.audience.enabled = false;
  pricing.audience.promoCodes = [];
  if (slotTemplates.length > 0) {
    pricing.slotPricingEnabled = true;
    pricing.slotOverrides = slotTemplates.map((slot, index) => ({
      id: `${slot.id}-override`,
      slotId: slot.id,
      label: `Slot ${index + 1}`,
      startAt: slot.startAt,
      endAt: null,
      price: basePrice + (index * 6),
      currency: 'USD'
    }));
  } else {
    pricing.slotPricingEnabled = false;
    pricing.slotOverrides = [];
  }
  return pricing;
}

export const URBAN_PHOTO_SPRINT_PROMO_CODES = [
  'VIPPHOTO20',
  'VIPSPRINT5',
  'LUCAGUEST10'
] as const;

function buildUrbanPhotoSprintPricing(): ContractTypes.PricingConfig {
  const pricing = buildCheckoutDemoPricing(25);
  pricing.audience.enabled = true;
  pricing.audience.vipPrice = 18;
  pricing.audience.promoCodes = [
    {
      id: 'urban-photo-vip-percent',
      code: URBAN_PHOTO_SPRINT_PROMO_CODES[0],
      action: {
        kind: 'decrease_percent',
        value: 20
      }
    },
    {
      id: 'urban-photo-vip-fixed',
      code: URBAN_PHOTO_SPRINT_PROMO_CODES[1],
      action: {
        kind: 'decrease_amount',
        value: 5
      }
    },
    {
      id: 'urban-photo-guest-percent',
      code: URBAN_PHOTO_SPRINT_PROMO_CODES[2],
      action: {
        kind: 'decrease_percent',
        value: 10
      }
    }
  ];
  return pricing;
}

function buildCheckoutDemoSubEventPricing(
  basePrice: number,
  enabled: boolean,
  chargeType: ContractTypes.PricingConfig['chargeType'] = 'per_attendee'
): ContractTypes.PricingConfig {
  const pricing = SeedPricingBuilder.createDefaultPricingConfig('subevent');
  pricing.enabled = enabled;
  pricing.basePrice = enabled ? basePrice : 0;
  pricing.currency = 'USD';
  pricing.chargeType = chargeType;
  pricing.minPrice = enabled ? Math.max(0, basePrice - 4) : 0;
  pricing.maxPrice = enabled ? basePrice + 8 : 0;
  return pricing;
}

function buildCheckoutDemoSubEventDefinitions(options: {
  sourceId: string;
  includePaidOptional: boolean;
}): ContractTypes.SubEventDefinitionDTO[] {
  const includedPricing = SeedPricingBuilder.createDefaultPricingConfig('subevent');
  const paidAddOnPricing = buildCheckoutDemoSubEventPricing(16, options.includePaidOptional, 'per_booking');
  const transportPricing = buildCheckoutDemoSubEventPricing(8, options.includePaidOptional);

  return [
    {
      id: `${options.sourceId}-main-session`,
      name: 'Main Session',
      description: 'Included in the base event price and aligned to the selected slot.',
      timing: 'During',
      offsetMinutes: 0,
      durationMinutes: 75,
      optional: false,
      capacityMin: 0,
      capacityMax: 24,
      pricing: includedPricing
    },
    {
      id: `${options.sourceId}-vip-lounge`,
      name: options.includePaidOptional ? 'VIP Lounge Access' : 'Community Lounge Access',
      description: options.includePaidOptional
        ? 'Optional add-on with a separate basket line and accommodation request support.'
        : 'Optional free add-on for the slot-based join flow.',
      timing: 'During',
      offsetMinutes: 20,
      durationMinutes: 45,
      optional: true,
      capacityMin: 0,
      capacityMax: 10,
      pricing: paidAddOnPricing
    },
    {
      id: `${options.sourceId}-transport-pickup`,
      name: 'Transport Pickup',
      description: 'Optional transport-style add-on so checkout can show an asset request path too.',
      timing: 'During',
      offsetMinutes: 0,
      durationMinutes: 20,
      optional: true,
      capacityMin: 0,
      capacityMax: 12,
      pricing: transportPricing
    }
  ];
}

function buildSunsetBeachVolleySubEventDefinitions(): ContractTypes.SubEventDefinitionDTO[] {
  const includedPricing = SeedPricingBuilder.createDefaultPricingConfig('subevent');
  return [
    {
      id: 'sunset-beach-volley-main-session',
      name: 'Main Session',
      description: 'Included beach volley rotation rounds for the selected Sunday slot.',
      timing: 'During',
      offsetMinutes: 0,
      durationMinutes: 120,
      optional: false,
      capacityMin: 0,
      capacityMax: 3,
      pricing: includedPricing,
      icon: 'sports_volleyball'
    },
    {
      id: 'sunset-beach-volley-side-activity',
      name: 'Side Activity',
      description: 'Casual teams, rotation rounds, and post-game snacks.',
      timing: 'After',
      offsetMinutes: 0,
      durationMinutes: 30,
      optional: true,
      capacityMin: 0,
      capacityMax: 8,
      pricing: buildCheckoutDemoSubEventPricing(9, true),
      icon: 'local_activity'
    }
  ];
}

function buildTournamentDemoStageDefinition(options: {
  sourceId: string;
  index: number;
  name: string;
  description: string;
  timing: ContractTypes.SubEventDefinitionTiming;
  offsetMinutes: number;
  durationMinutes: number;
  groups: readonly { name: string; min: number; max: number }[];
  leaderboardType: ContractTypes.TournamentLeaderboardType;
  advancePerGroup: number;
}): ContractTypes.SubEventDefinitionDTO {
  let capacityMin = 0;
  let capacityMax = 0;
  let groupCapacityMin = 0;
  let groupCapacityMax = 0;
  for (const { min, max } of options.groups) {
    capacityMin += Math.max(0, min);
    capacityMax += Math.max(0, max);
    groupCapacityMin = Math.max(groupCapacityMin, min);
    groupCapacityMax = Math.max(groupCapacityMax, min, max);
  }
  return {
    id: `${options.sourceId}-stage-${options.index + 1}`,
    name: options.name,
    description: options.description,
    timing: options.timing,
    offsetMinutes: options.offsetMinutes,
    durationMinutes: options.durationMinutes,
    location: 'Seattle · Demo Court',
    tournamentGroupCapacityMin: groupCapacityMin,
    tournamentGroupCapacityMax: groupCapacityMax,
    tournamentLeaderboardType: options.leaderboardType,
    tournamentAdvancePerGroup: options.advancePerGroup,
    optional: false,
    capacityMin,
    capacityMax,
    icon: 'emoji_events'
  };
}

function buildActiveTournamentDemoSubEventDefinitions(
  sourceId: string,
  timingPreset: 'default' | 'stage-one-active' | 'stage-two-active' = 'default'
): ContractTypes.SubEventDefinitionDTO[] {
  const timings = (() => {
    switch (timingPreset) {
      case 'stage-one-active':
        return { qualifierMinutes: 90, semifinalOffsetMinutes: 10, semifinalMinutes: 60, finalOffsetMinutes: 10, finalMinutes: 45 };
      case 'stage-two-active':
        return { qualifierMinutes: 10, semifinalOffsetMinutes: 5, semifinalMinutes: 75, finalOffsetMinutes: 10, finalMinutes: 45 };
      default:
        return { qualifierMinutes: 50, semifinalOffsetMinutes: 10, semifinalMinutes: 60, finalOffsetMinutes: 10, finalMinutes: 45 };
    }
  })();

  return [
    buildTournamentDemoStageDefinition({
      sourceId,
      index: 0,
      name: 'Qualifiers',
      description: 'Two balanced groups collect opening-round scores for the slot.',
      timing: 'During',
      offsetMinutes: 0,
      durationMinutes: timings.qualifierMinutes,
      groups: [
        { name: 'Group A', min: 2, max: 4 },
        { name: 'Group B', min: 2, max: 4 }
      ],
      leaderboardType: 'Score',
      advancePerGroup: 2
    }),
    buildTournamentDemoStageDefinition({
      sourceId,
      index: 1,
      name: 'Semifinals',
      description: 'Advancing players split into two shorter knockout groups.',
      timing: 'After',
      offsetMinutes: timings.semifinalOffsetMinutes,
      durationMinutes: timings.semifinalMinutes,
      groups: [
        { name: 'Court 1', min: 2, max: 3 },
        { name: 'Court 2', min: 2, max: 3 }
      ],
      leaderboardType: 'Fifa',
      advancePerGroup: 1
    }),
    buildTournamentDemoStageDefinition({
      sourceId,
      index: 2,
      name: 'Final',
      description: 'The top players finish the slot with a compact final stage.',
      timing: 'After',
      offsetMinutes: timings.finalOffsetMinutes,
      durationMinutes: timings.finalMinutes,
      groups: [
        { name: 'Final Table', min: 2, max: 4 }
      ],
      leaderboardType: 'Score',
      advancePerGroup: 0
    })
  ];
}

const SEED_INVITATIONS_BY_USER: Record<string, ActivityInvitationSeedItem[]> = {
  u1: [
    {
      id: 'i1',
      avatar: 'LP',
      inviter: 'Lina',
      description: 'Jazz Rooftop Session',
      when: 'Sat Feb 21, 8:00 PM',
      unread: 1,
      acceptedMemberUserIds: ['u5', 'u18', 'u19'],
      pendingMemberUserIds: ['u1', 'u20'],
      capacityTotal: 6,
      startAt: '2026-03-10T20:00:00',
      endAt: '2026-03-10T22:00:00'
    },
    {
      id: 'i2',
      avatar: 'NH',
      inviter: 'Noah',
      description: 'Open Padel Pairs',
      when: 'Sun Feb 22, 3:00 PM',
      unread: 1,
      acceptedMemberUserIds: ['u7', 'u21', 'u22'],
      pendingMemberUserIds: ['u1', 'u23'],
      capacityTotal: 6,
      startAt: '2026-03-11T15:00:00',
      endAt: '2026-03-11T17:30:00'
    },
    {
      id: 'i3',
      avatar: 'SY',
      inviter: 'System',
      description: 'Chat: Last-minute Ski Transfer',
      when: 'Sat Feb 21, 9:15 AM',
      unread: 2,
      acceptedMemberUserIds: ['u11', 'u24'],
      pendingMemberUserIds: ['u1', 'u25'],
      capacityTotal: 5,
      startAt: '2026-03-12T09:15:00',
      endAt: '2026-03-12T11:15:00'
    }
  ],
  u2: [{
    id: 'i4',
    avatar: 'MS',
    inviter: 'Maya',
    description: 'Foodie Crawl Team',
    when: 'Sun Feb 22, 6:30 PM',
    unread: 1,
    acceptedMemberUserIds: ['u4', 'u26', 'u27'],
    pendingMemberUserIds: ['u2', 'u28'],
    capacityTotal: 6,
    startAt: '2026-03-13T18:30:00',
    endAt: '2026-03-13T21:00:00'
  }],
  u3: [{
    id: 'i5',
    avatar: 'LH',
    inviter: 'Luca',
    description: 'Urban Photo Sprint',
    when: 'Mon Feb 23, 6:00 PM',
    unread: 1,
    acceptedMemberUserIds: ['u10', 'u29', 'u30'],
    pendingMemberUserIds: ['u3', 'u31'],
    capacityTotal: 6,
    startAt: '2026-03-14T18:00:00',
    endAt: '2026-03-14T20:00:00',
    pricing: buildUrbanPhotoSprintPricing()
  }]
};

const SEED_EVENTS_BY_USER: Record<string, ActivityEventSeedItem[]> = {
  u1: [
    {
      id: 'e1',
      avatar: 'SY',
      title: 'Alpine Cabin Supper',
      shortDescription: 'A small ski group winds down over soup while wet gloves and boots dry by the stove.',
      timeframe: 'Feb 27 - Mar 1',
      activity: 4,
      isAdmin: true
    },
    {
      id: 'e7',
      avatar: 'SY',
      title: 'Coffee and Book Swap',
      shortDescription: 'Readers trade wrapped recommendations and open them over coffee in a small circle.',
      timeframe: 'Mar 16 · 9:30 AM - 11:30 AM',
      activity: 1,
      isAdmin: true,
      startAt: '2026-02-26T09:30:00',
      endAt: '2026-02-26T11:30:00'
    },
    {
      id: 'e9',
      avatar: 'SY',
      title: 'Brunch Rotation',
      shortDescription: 'Table rotations every 20 minutes for fresh intros.',
      timeframe: 'Feb 27 · 1:30 PM - 3:30 PM',
      activity: 3,
      isAdmin: false,
      creatorUserId: 'u2',
      startAt: '2026-02-27T13:30:00',
      endAt: '2026-02-27T15:30:00'
    },
    {
      id: 'e10',
      avatar: 'SY',
      title: 'Golden Hour Meetup',
      shortDescription: 'Sunset meetup with check-in games and soft networking.',
      timeframe: 'Mar 14 · 6:15 PM - 8:45 PM',
      activity: 2,
      isAdmin: true
    },
    {
      id: 'e11',
      avatar: 'SY',
      title: 'Cross-Month Community Relay',
      shortDescription: 'Long-format challenge with rotating teams across multiple weekends.',
      timeframe: 'Mar 28 - May 6',
      activity: 5,
      isAdmin: true
    },
    {
      id: 'e12',
      avatar: 'SY',
      title: 'Spring Cohort Journey',
      shortDescription: 'Multi-stage mentorship/event arc with check-ins and shared tasks.',
      timeframe: 'Apr 26 - Jun 2',
      activity: 4,
      isAdmin: false,
      creatorUserId: 'u6'
    }
  ],
  u2: [
    {
      id: 'e4',
      avatar: 'SY',
      title: 'Sunrise Run + Brunch',
      shortDescription: 'Easy pace run and social brunch with optional pair mode.',
      timeframe: 'Feb 28 · 8:00 AM - 12:00 PM',
      activity: 2,
      isAdmin: false,
      creatorUserId: 'u13',
      startAt: '2026-02-24T08:00:00',
      endAt: '2026-02-24T12:00:00'
    },
    {
      id: 'e13',
      avatar: 'SY',
      title: 'Afterwork Tasting Circle',
      shortDescription: 'Host review pending while the guest list settles for tonight.',
      timeframe: 'Mar 11 · 6:30 PM - 9:30 PM',
      activity: 2,
      isAdmin: false,
      creatorUserId: 'u8',
      acceptedMemberUserIds: ['u8', 'u35', 'u36'],
      pendingMemberUserIds: ['u2', 'u37']
    },
    {
      id: 'waitlist-full-policy',
      avatar: 'SY',
      title: 'Full House Supper Club',
      shortDescription: 'A small paid table that is already full, useful for trying the wait-list flow.',
      timeframe: 'Apr 18 · 7:00 PM - 10:00 PM',
      activity: 4,
      isAdmin: true,
      creatorUserId: 'u2',
      startAt: '2026-04-18T19:00:00',
      endAt: '2026-04-18T22:00:00',
      frequency: 'One-time',
      ticketing: true,
      visibility: 'Public',
      blindMode: 'Open Event',
      location: 'Austin · Supper Club Kitchen',
      capacityMin: 4,
      capacityMax: 4,
      capacityTotal: 4,
      acceptedMemberUserIds: ['u2', 'u20', 'u21', 'u22'],
      pendingMemberUserIds: [],
      pricing: buildCheckoutDemoPricing(32),
      policiesEnabled: true,
      policies: buildCheckoutDemoPolicies(),
      topics: ['Food', 'Small Group', 'Waitlist'],
      rating: 9.4,
      boost: 100
    },
    {
      id: 'checkout-paid-slots',
      avatar: 'SY',
      title: 'Checkout Demo · Paid Multi-Slot',
      shortDescription: 'Choose a slot, approve policies, add optional paid extras, and continue to dummy pay.',
      timeframe: 'Apr 12 · multiple slots',
      activity: 3,
      isAdmin: false,
      creatorUserId: 'u2',
      startAt: '2026-04-12T18:00:00',
      endAt: '2026-06-14T23:00:00',
      frequency: 'Weekly',
      ticketing: true,
      visibility: 'Public',
      blindMode: 'Open Event',
      location: 'Austin · Checkout Demo Hall',
      capacityMin: 6,
      capacityMax: 18,
      acceptedMemberUserIds: ['u40', 'u41'],
      pendingMemberUserIds: ['u42'],
      slotsEnabled: true,
      slotTemplates: [
        {
          id: 'checkout-paid-slots-slot-1',
          startAt: '2026-04-12T18:30:00'
        },
        {
          id: 'checkout-paid-slots-slot-2',
          startAt: '2026-04-12T20:15:00'
        }
      ],
      pricing: buildCheckoutDemoPricing(38, [
        {
          id: 'checkout-paid-slots-slot-1',
          startAt: '2026-04-12T18:30:00'
        },
        {
          id: 'checkout-paid-slots-slot-2',
          startAt: '2026-04-12T20:15:00'
        }
      ]),
      policiesEnabled: true,
      policies: buildCheckoutDemoPolicies(),
      subEventDefinitions: buildCheckoutDemoSubEventDefinitions({
        sourceId: 'checkout-paid-slots',
        includePaidOptional: true
      }),
      rating: 9.2,
      boost: 99
    }
  ],
  u3: [
    {
      id: 'mingle-demo-nagy-eszter',
      avatar: 'NE',
      title: 'Mingle Demo · Table Rotation Social',
      shortDescription: 'A live social mixer with four planned rounds and table assignments for eligible event participants.',
      timeframe: 'Mingle demo',
      activity: 0,
      status: 'A',
      isAdmin: true,
      creatorUserId: 'u3',
      startAt: '2026-09-21T18:00:00',
      endAt: '2026-09-21T21:00:00',
      frequency: 'One-time',
      ticketing: true,
      visibility: 'Public',
      blindMode: 'Open Event',
      location: 'Seattle · Mingle Demo Hall',
      capacityMin: 8,
      capacityMax: 24,
      capacityTotal: 24,
      acceptedMemberUserIds: ['u3', 'u1', 'u2', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9'],
      pendingMemberUserIds: [],
      policiesEnabled: true,
      policies: [{
        id: 'mingle-demo-flow',
        title: 'Live table flow',
        description: 'Follow the current table assignment. Round timing may change while the event is running.',
        required: true
      }],
      subEventsEnabled: true,
      subEventDefinitions: [],
      mode: 'Mingle',
      mingleConfiguration: {
        groupSize: 4,
        plannedRounds: 4,
        roundDurationMinutes: 20,
        breakDurationMinutes: 5,
        requireGenderBalance: true
      },
      topics: ['Mingle', 'Social', 'Networking'],
      rating: 9.5,
      boost: 100
    },
    {
      id: 'asset-join-demo-nagy-eszter',
      avatar: 'NE',
      title: 'Asset Join Demo · Shuttle Seat',
      shortDescription: 'Accepted event with a transport assignment that Nagy Eszter can join directly.',
      timeframe: 'Jul 18 · 5:30 PM - 8:30 PM',
      activity: 1,
      status: 'A',
      isAdmin: false,
      creatorUserId: 'u11',
      startAt: '2026-07-18T17:30:00',
      endAt: '2026-07-18T20:30:00',
      generated: true,
      frequency: 'One-time',
      ticketing: false,
      visibility: 'Public',
      blindMode: 'Open Event',
      location: 'Seattle · Demo Pickup Point',
      capacityMin: 2,
      capacityMax: 12,
      acceptedMemberUserIds: ['u3', 'u11'],
      pendingMemberUserIds: [],
      subEventsEnabled: true,
      subEventDefinitions: buildCheckoutDemoSubEventDefinitions({
        sourceId: 'asset-join-demo-nagy-eszter',
        includePaidOptional: false
      }),
      topics: ['Demo', 'Transport', 'Asset Join'],
      rating: 9.0,
      boost: 100
    },
    {
      id: 'e5',
      avatar: 'SY',
      title: 'Wheel-Thrown Pottery Lab',
      shortDescription: 'Beginners center clay and compare forms at a row of working wheels.',
      timeframe: 'Mar 3 · 6:00 PM - 10:00 PM',
      activity: 2,
      isAdmin: false,
      creatorUserId: 'u11',
      startAt: '2026-02-25T18:00:00',
      endAt: '2026-02-25T22:00:00'
    },
    {
      id: 'e14',
      avatar: 'SY',
      title: 'Moonlight Boardwalk Mixer',
      shortDescription: 'Approval queue is still open while the organizer finalizes the pair rotations.',
      timeframe: 'Mar 13 · 7:15 PM - 10:15 PM',
      activity: 2,
      isAdmin: false,
      creatorUserId: 'u7',
      acceptedMemberUserIds: ['u7', 'u38', 'u39'],
      pendingMemberUserIds: ['u3']
    },
    {
      id: 'waitlist-full-free',
      avatar: 'SY',
      title: 'Tiny Vinyl Listening Room',
      shortDescription: 'Free four-seat listening session with no open spots, seeded for wait-list testing.',
      timeframe: 'Apr 19 · 8:00 PM - 10:00 PM',
      activity: 3,
      isAdmin: true,
      creatorUserId: 'u3',
      startAt: '2026-04-19T20:00:00',
      endAt: '2026-04-19T22:00:00',
      frequency: 'One-time',
      ticketing: false,
      visibility: 'Public',
      blindMode: 'Open Event',
      location: 'Austin · Eastside Listening Room',
      capacityMin: 4,
      capacityMax: 4,
      capacityTotal: 4,
      acceptedMemberUserIds: ['u3', 'u23', 'u24', 'u25'],
      pendingMemberUserIds: [],
      policiesEnabled: true,
      policies: buildCheckoutDemoPolicies(),
      topics: ['Music', 'Culture', 'Waitlist'],
      rating: 9.0,
      boost: 99
    },
    {
      id: 'checkout-paid-policy',
      avatar: 'SY',
      title: 'Checkout Demo · Paid One-Slot Policy',
      shortDescription: 'Paid one-slot join flow, so you can test policies and add-ons with checkout.',
      timeframe: 'Apr 13 · 7:00 PM - 10:00 PM',
      activity: 2,
      isAdmin: false,
      creatorUserId: 'u3',
      startAt: '2026-04-13T19:00:00',
      endAt: '2026-04-13T22:00:00',
      frequency: 'One-time',
      ticketing: true,
      visibility: 'Public',
      blindMode: 'Open Event',
      location: 'Austin · Policy Demo Studio',
      capacityMin: 4,
      capacityMax: 16,
      acceptedMemberUserIds: ['u43', 'u44'],
      pendingMemberUserIds: ['u45'],
      slotsEnabled: true,
      slotTemplates: [
        {
          id: 'checkout-paid-policy-slot-1',
          startAt: '2026-04-13T19:00:00'
        }
      ],
      pricing: buildCheckoutDemoPricing(22, [
        {
          id: 'checkout-paid-policy-slot-1',
          startAt: '2026-04-13T19:00:00'
        }
      ]),
      policiesEnabled: true,
      policies: buildCheckoutDemoPolicies(),
      subEventDefinitions: buildCheckoutDemoSubEventDefinitions({
        sourceId: 'checkout-paid-policy',
        includePaidOptional: true
      }),
      rating: 9.1,
      boost: 98
    },
    {
      id: 'checkout-free-slots',
      avatar: 'SY',
      title: 'Checkout Demo · Free Multi-Slot',
      shortDescription: 'Free recurring event with multiple slots, so you can test slot-only join without payment.',
      timeframe: 'Apr 14 · multiple slots',
      activity: 2,
      isAdmin: false,
      creatorUserId: 'u3',
      startAt: '2026-04-14T12:30:00',
      endAt: '2026-05-26T18:00:00',
      frequency: 'Weekly',
      ticketing: false,
      visibility: 'Public',
      blindMode: 'Open Event',
      location: 'Austin · Slot Demo Yard',
      capacityMin: 6,
      capacityMax: 20,
      acceptedMemberUserIds: ['u46', 'u47'],
      pendingMemberUserIds: ['u48'],
      slotsEnabled: true,
      slotTemplates: [
        {
          id: 'checkout-free-slots-slot-1',
          startAt: '2026-04-14T13:00:00'
        },
        {
          id: 'checkout-free-slots-slot-2',
          startAt: '2026-04-14T15:00:00'
        }
      ],
      pricing: SeedPricingBuilder.createDefaultPricingConfig('event'),
      subEventDefinitions: buildCheckoutDemoSubEventDefinitions({
        sourceId: 'checkout-free-slots',
        includePaidOptional: false
      }),
      rating: 8.9,
      boost: 97
    },
    {
      id: 'active-tournament-slots',
      avatar: 'NE',
      title: 'Tournament Demo · Active Slot Cup',
      shortDescription: 'Published tournament seed with two playable slots and three staged rounds.',
      timeframe: 'Feb 20 · multiple slots',
      activity: 5,
      status: 'A',
      isAdmin: true,
      creatorUserId: 'u3',
      startAt: '2026-02-18T04:00:00',
      endAt: '2026-02-18T08:30:00',
      frequency: 'One-time',
      ticketing: false,
      visibility: 'Public',
      blindMode: 'Open Event',
      location: 'Seattle · Tournament Demo Court',
      capacityMin: 4,
      capacityMax: 16,
      capacityTotal: 16,
      acceptedMemberUserIds: ['u3', 'u5', 'u18', 'u19', 'u20', 'u21', 'u22', 'u23'],
      pendingMemberUserIds: ['u24', 'u25'],
      slotsEnabled: true,
      slotTemplates: [
        {
          id: 'active-tournament-slots-evening',
          startAt: '2026-02-18T04:30:00',
          subEventDefinitions: buildActiveTournamentDemoSubEventDefinitions(
            'active-tournament-slots-evening',
            'stage-one-active'
          )
        },
        {
          id: 'active-tournament-slots-late',
          startAt: '2026-02-18T05:00:00',
          subEventDefinitions: buildActiveTournamentDemoSubEventDefinitions(
            'active-tournament-slots-late',
            'stage-two-active'
          )
        }
      ],
      pricing: SeedPricingBuilder.createDefaultPricingConfig('event'),
      subEventsEnabled: true,
      subEventDefinitions: buildActiveTournamentDemoSubEventDefinitions('active-tournament-slots'),
      mode: 'Tournament',
      topics: ['Tournament', 'Games', 'Competition'],
      rating: 9.6,
      boost: 100
    },
    {
      id: 'feedback-showcase-nagy-eszter-studio',
      avatar: 'NE',
      title: 'Feedback Demo · Studio Recap',
      shortDescription: 'Past creator meetup seeded so feedback is always available for carousel testing.',
      timeframe: 'Feedback demo',
      activity: 2,
      isAdmin: false,
      creatorUserId: 'u11',
      startAt: '2026-01-12T18:00:00',
      endAt: '2026-01-12T21:00:00',
      generated: true,
      visibility: 'Public',
      blindMode: 'Open Event',
      location: 'Seattle · Demo Studio',
      acceptedMemberUserIds: ['u3', 'u4', 'u5'],
      pendingMemberUserIds: [],
      topics: ['Feedback', 'Creative', 'Demo']
    },
    {
      id: 'feedback-showcase-nagy-eszter-social',
      avatar: 'NE',
      title: 'Feedback Demo · Social Lab',
      shortDescription: 'Second past event for checking multi-card feedback carousel behavior.',
      timeframe: 'Feedback demo',
      activity: 2,
      isAdmin: false,
      creatorUserId: 'u7',
      startAt: '2026-01-13T19:00:00',
      endAt: '2026-01-13T22:00:00',
      generated: true,
      visibility: 'Public',
      blindMode: 'Open Event',
      location: 'Seattle · Demo Lounge',
      acceptedMemberUserIds: ['u3', 'u1', 'u2'],
      pendingMemberUserIds: [],
      topics: ['Feedback', 'Social', 'Demo']
    },
    {
      id: 'e3',
      avatar: 'SY',
      title: 'Night Food League',
      shortDescription: 'Three-spot tasting route with ranking and vibe voting.',
      timeframe: 'Mar 12 · 7:30 PM - 11:30 PM',
      activity: 3,
      isAdmin: true,
      visibility: 'Public',
      creatorUserId: 'u3',
      startAt: '2026-02-21T19:30:00',
      endAt: '2026-02-21T23:30:00'
    }
  ],
  u10: [
    {
      id: 'e2',
      avatar: 'SY',
      title: 'Urban Photo Marathon',
      shortDescription: 'Creative city walk with checkpoints and mini challenges.',
      timeframe: 'Mar 8 · 10:00 AM - 7:00 PM',
      activity: 1,
      isAdmin: true,
      visibility: 'Public',
      creatorUserId: 'u10',
      acceptedMemberUserIds: ['u10', 'u14', 'u15'],
      pendingMemberUserIds: ['u1', 'u16']
    }
  ],
  u4: [
    {
      id: 'e6',
      avatar: 'SY',
      title: 'Sunset Beach Volley',
      shortDescription: 'Casual teams, rotation rounds, and post-game snacks.',
      timeframe: 'Every Sun · 5:00 PM - 8:30 PM',
      activity: 2,
      isAdmin: true,
      visibility: 'Public',
      creatorUserId: 'u4',
      startAt: '2026-02-22T17:00:00',
      endAt: '2026-05-17T20:30:00',
      frequency: 'Weekly',
      ticketing: true,
      slotsEnabled: true,
      slotTemplates: [
        {
          id: 'sunset-beach-volley-sunday-evening',
          startAt: '2026-02-22T17:00:00'
        }
      ],
      pricing: buildCheckoutDemoPricing(24, [
        {
          id: 'sunset-beach-volley-sunday-evening',
          startAt: '2026-02-22T17:00:00'
        }
      ]),
      policiesEnabled: true,
      policies: buildCheckoutDemoPolicies(),
      subEventDefinitions: buildSunsetBeachVolleySubEventDefinitions()
    }
  ],
  u12: [
    {
      id: 'e8',
      avatar: 'SY',
      title: 'Lakeside Walk Lab',
      shortDescription: 'Guided walk with paired mini-conversations.',
      timeframe: 'Feb 27 · 11:15 AM - 1:00 PM',
      activity: 2,
      isAdmin: true,
      visibility: 'Public',
      creatorUserId: 'u12',
      startAt: '2026-02-25T11:15:00',
      endAt: '2026-02-25T13:00:00'
    }
  ]
};

const SEED_HOSTING_BY_USER: Record<string, ActivityHostingSeedItem[]> = {
  u1: [
    {
      id: 'h1',
      avatar: 'FA',
      title: 'Weekly Padel League',
      shortDescription: 'Own recurring event with two sub-events and tournament mode.',
      timeframe: 'Every Fri · 6:00 PM',
      activity: 3
    },
    {
      id: 'h2',
      avatar: 'FA',
      title: 'Spring City Festival Crew',
      shortDescription: 'Own hosted event, pending join requests and role assignments.',
      timeframe: 'Apr 4 · 4:00 PM - 11:00 PM',
      activity: 2
    }
  ],
  u2: [
    {
      id: 'h3',
      avatar: 'KB',
      title: 'Sunday Bike Social',
      shortDescription: 'Own hosted route event with optional accessories list.',
      timeframe: 'Every Sun · 9:30 AM',
      activity: 1
    }
  ],
  u3: [
    {
      id: 'h4',
      avatar: 'NE',
      title: 'Creative Nights Series',
      shortDescription: 'Own hosted monthly event, open applications pending.',
      timeframe: 'Monthly · First Thu',
      activity: 1
    }
  ]
};

const SEED_STATUS_BY_ID: Record<string, ActivityEventRecord['status']> = {
  e1: 'A',
  e4: 'A',
  e5: 'A',
  e7: 'DR',
  e10: 'A',
  e11: 'DR',
  h1: 'A',
  h2: 'A',
  h3: 'DR',
  h4: 'DR'
};

type SeedEventRecord = ActivityEventRecord & Required<Pick<ActivityEventRecord,
  'adminIds' | 'acceptedMemberUserIds' | 'pendingMemberUserIds'>>;

interface ActivityEventSeedOverrides {
  startAt?: string;
  endAt?: string;
  distanceKm?: number;
  autoInviter?: boolean;
  frequency?: string;
  ticketing?: boolean;
  approvalRequired?: boolean;
  visibility?: ActivityEventRecord['visibility'];
  blindMode?: ActivityEventRecord['blindMode'];
  imageUrl?: string;
  sourceLink?: string;
  location?: string;
  locationCoordinates?: LocationCoordinates;
  capacityMin?: number | null;
  capacityMax?: number | null;
  capacityTotal?: number | null;
  acceptedMemberUserIds?: string[];
  pendingMemberUserIds?: string[];
  topics?: string[];
  pricing?: ContractTypes.PricingConfig | null;
  policiesEnabled?: boolean;
  policies?: ContractTypes.EventPolicyDTO[];
  slotsEnabled?: boolean;
  slotTemplates?: ContractTypes.EventSlotTemplateDTO[];
  generated?: boolean;
  subEventsEnabled?: boolean;
  subEventDefinitions?: ContractTypes.SubEventDefinitionDTO[];
  mode?: ContractTypes.EventMode;
  mingleConfiguration?: ContractTypes.MingleConfigurationDTO | null;
  rating?: number;
  boost?: number;
  affinity?: number;
}

export class SeedEventsBuilder {
  private static readonly SLOT_READ_MODEL_USER_ID = '__slot_read_model__';

  static buildSeedInvitationItemsByUser(): Record<string, ActivityInvitationSeedItem[]> {
    return Object.fromEntries(
      Object.keys(SEED_INVITATIONS_BY_USER).map(userId => [userId, this.buildSeedInvitations(userId)])
    );
  }

  static buildSeedInvitations(userId: string): ActivityInvitationSeedItem[] {
    return (SEED_INVITATIONS_BY_USER[userId] ?? []).map(item => {
      const demo = demoEventPlaceholder(`demo-event-invitations:${userId}:${item.id}`);
      return {
        ...item,
        description: demo.title,
        shortDescription: demo.subtitle,
        imageUrl: demo.imageUrl,
        location: demo.location,
        topics: [...demo.topics],
        pricing: item.pricing && SeedPricingBuilder.clonePricingConfig(item.pricing),
        acceptedMemberUserIds: item.acceptedMemberUserIds?.slice(),
        pendingMemberUserIds: item.pendingMemberUserIds?.slice(),
        policiesEnabled: item.policiesEnabled === true,
        policies: this.clonePolicies(item.policies)
      };
    });
  }

  static buildSeedEventItemsByUser(): Record<string, ActivityEventSeedItem[]> {
    return this.buildSeedItemsByOwner('events', SEED_EVENTS_BY_USER);
  }

  static buildSeedHostingItemsByUser(): Record<string, ActivityHostingSeedItem[]> {
    return this.buildSeedItemsByOwner('hosting', SEED_HOSTING_BY_USER);
  }

  private static buildSeedItemsByOwner(
    type: 'events' | 'hosting',
    source: Record<string, ActivityEventSeedItem[]>
  ): Record<string, ActivityEventSeedItem[]> {
    return Object.fromEntries(Object.entries(source).map(([userId, items]) => [
      userId,
      items.map(item => {
        const demo = demoEventPlaceholder(`demo-event-${type}:${userId}:${item.id}`);
        const copy = {
          ...item,
          imageUrl: demo.imageUrl,
          pricing: item.pricing && SeedPricingBuilder.clonePricingConfig(item.pricing),
          policiesEnabled: item.policiesEnabled === true,
          policies: this.clonePolicies(item.policies),
          slotTemplates: this.cloneSlotTemplates(item.slotTemplates),
          subEventDefinitions: this.cloneSubEventDefinitions(item.subEventDefinitions),
          acceptedMemberUserIds: item.acceptedMemberUserIds?.slice(),
          pendingMemberUserIds: item.pendingMemberUserIds?.slice()
        };
        if (type === 'events' && item.mode === 'Mingle') {
          return {
            ...copy,
            topics: item.topics?.slice(),
            mingleConfiguration: ActivityEventDetailDTO.normalizeMingleConfiguration(item.mingleConfiguration)
          };
        }
        return {
          ...copy,
          title: demo.title,
          shortDescription: demo.subtitle,
          location: demo.location,
          topics: [...demo.topics]
        };
      })
    ]));
  }

  static buildSeedStatusById(): Record<string, ActivityEventRecord['status']> {
    return { ...SEED_STATUS_BY_ID };
  }

  static buildRecordCollection(options: {
    invitationsByUser: Record<string, readonly ActivityInvitationSeedItem[]>;
    eventsByUser: Record<string, readonly ActivityEventSeedItem[]>;
    hostingByUser: Record<string, readonly ActivityHostingSeedItem[]>;
    statusById?: Record<string, ActivityEventRecord['status']>;
  }): ActivityEventRecordCollection {
    const byId: Record<string, SeedEventRecord> = {};
    const ids: string[] = [];
    const creatorUserIdByEventId = this.buildCreatorUserIdByEventId(options);

    for (const [userId, items] of Object.entries(options.invitationsByUser)) {
      for (const item of items) {
        const recordKey = this.buildRecordKey(userId, 'invitations', item.id);
        const creatorUserId = this.resolveInvitationCreatorUserId(item, userId, creatorUserIdByEventId);
        byId[recordKey] = this.buildRecord({
          id: item.id,
          userId,
          type: 'invitations',
          avatar: item.avatar,
          title: item.description,
          subtitle: item.shortDescription?.trim() || item.inviter,
          timeframe: item.when,
          inviter: item.inviter,
          unread: item.unread,
          activity: 0,
          trashedAtIso: null,
          creatorUserId,
          adminIds: [creatorUserId],
          seed: this.extractSeedOverrides(item)
        });
        ids.push(recordKey);
      }
    }

    for (const [userId, items] of Object.entries(options.eventsByUser)) {
      for (const item of items) {
        const creatorUserId = creatorUserIdByEventId.get(item.id) ?? userId;
        const recordKey = this.buildRecordKey(userId, 'events', item.id);
        byId[recordKey] = this.buildRecord({
          id: item.id,
          userId,
          type: 'events',
          avatar: item.avatar,
          title: item.title,
          subtitle: item.shortDescription,
          timeframe: item.timeframe,
          inviter: null,
          unread: 0,
          activity: item.activity,
          status: item.status ?? options.statusById?.[item.id] ?? 'A',
          trashedAtIso: null,
          creatorUserId,
          adminIds: [
            ...(item.adminIds ?? []),
            creatorUserId,
            ...(item.isAdmin || creatorUserId === userId ? [userId] : [])
          ],
          seed: this.extractSeedOverrides(item)
        });
        ids.push(recordKey);
      }
    }

    for (const [userId, items] of Object.entries(options.hostingByUser)) {
      for (const item of items) {
        const recordKey = this.buildRecordKey(userId, 'hosting', item.id);
        const creatorUserId = creatorUserIdByEventId.get(item.id)!;
        byId[recordKey] = this.buildRecord({
          id: item.id,
          userId,
          type: 'hosting',
          avatar: item.avatar,
          title: item.title,
          subtitle: item.shortDescription,
          timeframe: item.timeframe,
          inviter: null,
          unread: 0,
          activity: item.activity,
          status: item.status ?? options.statusById?.[item.id] ?? 'A',
          trashedAtIso: null,
          creatorUserId,
          adminIds: [
            ...(item.adminIds ?? []),
            creatorUserId,
            userId
          ],
          seed: this.extractSeedOverrides(item)
        });
        ids.push(recordKey);
      }
    }

    return this.materializeSeedSlotRecords(
      this.rebalanceVisibleActiveEventParticipation({ byId, ids })
    );
  }

  private static rebalanceVisibleActiveEventParticipation(
    collection: { byId: Record<string, SeedEventRecord>; ids: string[] }
  ): ActivityEventRecordCollection {
    const recordsByEventId = new Map<string, SeedEventRecord[]>();
    for (const id of collection.ids) {
      const record = collection.byId[id];
      if (!record?.id) {
        continue;
      }
      const records = recordsByEventId.get(record.id) ?? [];
      records.push(record);
      recordsByEventId.set(record.id, records);
    }

    const byId: Record<string, ActivityEventRecord> = {};
    const ids: string[] = [];
    for (const records of recordsByEventId.values()) {
      const canonical = this.buildCanonicalEventRecord(records);
      const recordKey = this.buildRecordKey(canonical.userId, canonical.type, canonical.id);
      byId[recordKey] = canonical;
      ids.push(recordKey);

      for (const record of records) {
        if (record.type !== 'events' || this.isRecordAdmin(record) || record.generated !== true || record.userId === canonical.userId) {
          continue;
        }
        const generatedRecordKey = this.buildRecordKey(record.userId, record.type, record.id);
        if (byId[generatedRecordKey]) {
          continue;
        }
        byId[generatedRecordKey] = this.cloneRecord(record);
        ids.push(generatedRecordKey);
      }
    }

    return {
      byId,
      ids
    };
  }

  private static materializeSeedSlotRecords(
    collection: ActivityEventRecordCollection
  ): ActivityEventRecordCollection {
    const byId: Record<string, ActivityEventRecord> = { ...collection.byId };
    const ids = [...collection.ids];
    const existingIds = new Set(ids);
    const parents = ids
      .map(id => byId[id])
      .filter((record): record is ActivityEventRecord => isSlotParentRecord(record));

    for (const parent of parents) {
      for (const record of this.buildSeedGeneratedSlotRecordsForParent(parent)) {
        const recordKey = this.buildRecordKey(record.userId, record.type, record.id);
        byId[recordKey] = record;
        if (!existingIds.has(recordKey)) {
          ids.push(recordKey);
          existingIds.add(recordKey);
        }
      }
    }

    return { byId, ids };
  }

  private static buildSeedGeneratedSlotRecordsForParent(parent: ActivityEventRecord): ActivityEventRecord[] {
    const parentStart = UiDateUtils.parseDate(parent.startAtIso);
    const parentEnd = UiDateUtils.parseDate(parent.endAtIso);
    if (!parentStart || !parentEnd) {
      return [];
    }

    return mapEventSlots(parent, parentStart, parentEnd, { start: parentStart, end: parentEnd },
      (template, start, end, definitions) =>
        this.buildSeedGeneratedSlotRecord(parent, template, start, end, definitions));
  }

  private static buildSeedGeneratedSlotRecord(
    parent: ActivityEventRecord,
    template: ContractTypes.EventSlotTemplateDTO,
    startAt: Date,
    endAt: Date,
    definitions: readonly ContractTypes.SubEventDefinitionDTO[]
  ): ActivityEventRecord {
    const sourceId = generatedSlotSourceId(parent.id, template.id, startAt);
    return {
      ...this.cloneRecord(parent),
      id: sourceId,
      userId: SeedEventsBuilder.SLOT_READ_MODEL_USER_ID,
      type: 'events',
      title: parent.title,
      subtitle: parent.subtitle,
      timeframe: ActivityEventDetailDTO.formatTimeframeLabel(startAt, endAt, 'One-time'),
      inviter: null,
      unread: 0,
      activity: 0,
      trashedAtIso: null,
      creatorUserId: SeedEventsBuilder.SLOT_READ_MODEL_USER_ID,
      startAtIso: startAt.toISOString(),
      endAtIso: endAt.toISOString(),
      slotsEnabled: false,
      slotTemplates: [],
      parentEventId: parent.id,
      slotTemplateId: template.id,
      generated: true,
      eventType: 'slot',
      nextSlot: null,
      upcomingSlots: [],
      acceptedMembers: 0,
      pendingMembers: 0,
      acceptedMemberUserIds: [],
      pendingMemberUserIds: [],
      invitedMemberUserIds: [],
      pendingRequestMemberUserIds: [],
      subEventsEnabled: false,
      subEventDefinitions: ActivityEventDetailDTO.normalizeSubEventDefinitions(definitions),
      subEvents: []
    };
  }

  private static buildSeededSubEventsFromDefinitions(
    definitions: readonly ContractTypes.SubEventDefinitionDTO[],
    record: Pick<ActivityEventRecord, 'id' | 'startAtIso' | 'endAtIso' | 'acceptedMembers' | 'pendingMembers' | 'capacityMax' | 'creatorUserId'>
  ): ContractTypes.SubEventDTO[] {
    if (definitions.length === 0) {
      return [];
    }
    const slotStartMs = UiDateUtils.toSortableDate(record.startAtIso);
    const items = ActivityEventDetailDTO.subEventDefinitionTimeline(definitions)
      .map(({ item, startOffsetMinutes, durationMinutes }, index): ContractTypes.SubEventDTO => {
        const subEventId = `${item.id ?? ''}`.trim() || `${record.id}-subevent-${index + 1}`;
        const startAt = Number.isFinite(slotStartMs) && slotStartMs > 0
          ? UiDateUtils.toIsoDateTime(new Date(slotStartMs + (startOffsetMinutes * 60 * 1000)))
          : record.startAtIso;
        const endAt = Number.isFinite(slotStartMs) && slotStartMs > 0
          ? UiDateUtils.toIsoDateTime(new Date(slotStartMs + ((startOffsetMinutes + durationMinutes) * 60 * 1000)))
          : record.endAtIso;
        const capacityMin = this.normalizeCount(item.capacityMin) ?? 0;
        const capacityMax = Math.max(
          capacityMin,
          this.normalizeCount(item.capacityMax)
            ?? this.normalizeCount(item.tournamentGroupCapacityMax)
            ?? capacityMin
        );
        const tournamentGroupCapacityMin = this.normalizeCount(item.tournamentGroupCapacityMin);
        const tournamentGroupCapacityMax = this.normalizeCount(item.tournamentGroupCapacityMax);
        const normalizedTournamentGroupCapacityMax = Math.max(
          tournamentGroupCapacityMin ?? 0,
          tournamentGroupCapacityMax ?? tournamentGroupCapacityMin ?? 0
        );
        const hasTournamentGroups = (tournamentGroupCapacityMin ?? 0) > 0
          || (tournamentGroupCapacityMax ?? 0) > 0;
        const incomingGroupCapacity = Math.max(1, record.capacityMax ?? capacityMax);
        const groupsNeededForMaximum = normalizedTournamentGroupCapacityMax > 0
          ? Math.ceil(incomingGroupCapacity / normalizedTournamentGroupCapacityMax)
          : 0;
        const groupsAllowedByMinimum = tournamentGroupCapacityMin
          ? Math.max(1, Math.floor(incomingGroupCapacity / tournamentGroupCapacityMin))
          : groupsNeededForMaximum;
        const acceptedSeed = item.optional
          ? Math.min(Math.max(1, capacityMax), Math.max(1, record.acceptedMembers))
          : Math.min(Math.max(0, capacityMax), Math.max(0, record.acceptedMembers));
        const pendingSeed = Math.max(
          1,
          Math.min(Math.max(capacityMax, 4), Math.max(1, record.pendingMembers))
        );
        return {
          id: subEventId,
          name: `${item.name ?? ''}`.trim() || `Sub Event ${index + 1}`,
          description: `${item.description ?? ''}`.trim(),
          startAt,
          endAt,
          location: `${item.location ?? ''}`.trim(),
          createdByUserId: `${record.creatorUserId ?? ''}`.trim() || undefined,
          tournamentGroupCapacityMin: item.tournamentGroupCapacityMin,
          tournamentGroupCapacityMax: item.tournamentGroupCapacityMax,
          tournamentLeaderboardType: item.tournamentLeaderboardType,
          tournamentAdvancePerGroup: item.tournamentAdvancePerGroup,
          groupsCount: hasTournamentGroups && normalizedTournamentGroupCapacityMax > 0
            ? Math.min(groupsNeededForMaximum, groupsAllowedByMinimum)
            : undefined,
          groupsPending: hasTournamentGroups ? 0 : undefined,
          optional: item.optional === true,
          pricing: item.pricing ? SeedPricingBuilder.clonePricingConfig(item.pricing) : item.pricing,
          capacityMin,
          capacityMax,
          membersAccepted: acceptedSeed,
          membersPending: pendingSeed,
          carsPending: index % 2 === 0 ? 1 : 0,
          accommodationPending: item.optional ? 1 : 0,
          suppliesPending: item.optional ? 1 : 2,
          slotStartOffsetMinutes: startOffsetMinutes,
          slotDurationMinutes: durationMinutes,
          stageStatus: hasTournamentGroups ? 'RS' : undefined,
          stageStatusReason: hasTournamentGroups ? 'awaiting-tournament-start' : undefined
        };
      });
    return ActivityEventDetailDTO.normalizeSubEvents(items);
  }

  private static buildCanonicalEventRecord(records: readonly SeedEventRecord[]): ActivityEventRecord {
    const preferred = records.reduce((current, next) =>
      this.shouldPreferParticipationCanonicalRecord(next, current) ? next : current
    );
    const creatorUserId = preferred.creatorUserId;
    const adminIds = this.uniqueStrings([
      creatorUserId,
      ...records.flatMap(record => record.adminIds),
      ...records
        .filter(record => this.isRecordAdmin(record) || record.type === 'hosting' || record.userId === record.creatorUserId)
        .map(record => record.userId)
    ]);
    const acceptedMemberUserIds = this.uniqueStrings([
      ...records.flatMap(record => record.acceptedMemberUserIds),
      ...adminIds
    ]);
    const accepted = new Set(acceptedMemberUserIds);
    const invitedMemberUserIds = this.uniqueStrings(records
      .filter(record => record.type === 'invitations')
      .flatMap(record => [record.userId, ...record.pendingMemberUserIds])
    ).filter(userId => !accepted.has(userId));
    const invited = new Set(invitedMemberUserIds);
    const pendingRequestMemberUserIds = this.uniqueStrings(records
      .filter(record => record.type !== 'invitations')
      .flatMap(record => record.pendingMemberUserIds)
    ).filter(userId => !accepted.has(userId) && !invited.has(userId));
    const pendingMemberUserIds = [...invitedMemberUserIds, ...pendingRequestMemberUserIds];
    return {
      ...this.cloneRecord(preferred),
      userId: creatorUserId,
      type: 'events',
      adminIds,
      creatorUserId,
      acceptedMembers: acceptedMemberUserIds.length,
      pendingMembers: pendingMemberUserIds.length,
      acceptedMemberUserIds,
      pendingMemberUserIds,
      invitedMemberUserIds,
      pendingRequestMemberUserIds,
      ticketing: records.some(record => record.ticketing === true),
      capacityTotal: Math.max(preferred.capacityTotal, acceptedMemberUserIds.length)
    };
  }

  private static shouldPreferParticipationCanonicalRecord(next: SeedEventRecord, current: SeedEventRecord): boolean {
    // The collection is built in invitation, event, hosting order.
    if (next.type !== current.type) return true;
    const nextAdmin = this.isRecordAdmin(next);
    const currentAdmin = this.isRecordAdmin(current);
    if (nextAdmin !== currentAdmin) {
      return nextAdmin;
    }
    return UiDateUtils.toSortableDate(next.startAtIso) < UiDateUtils.toSortableDate(current.startAtIso);
  }

  private static isRecordAdmin(record: Pick<SeedEventRecord, 'userId' | 'creatorUserId' | 'adminIds'>): boolean {
    const userId = record.userId.trim();
    return !!userId && (
      record.creatorUserId === userId
      || record.adminIds.includes(userId)
    );
  }

  static cloneRecord(record: ActivityEventRecord): ActivityEventRecord {
    return {
      ...record,
      adminIds: [...(record.adminIds ?? [])],
      acceptedMemberUserIds: [...(record.acceptedMemberUserIds ?? [])],
      pendingMemberUserIds: [...(record.pendingMemberUserIds ?? [])],
      invitedMemberUserIds: [...(record.invitedMemberUserIds ?? [])],
      pendingRequestMemberUserIds: [...(record.pendingRequestMemberUserIds ?? [])],
      locationCoordinates: this.cloneLocationCoordinates(record.locationCoordinates),
      pricing: record.pricing ? SeedPricingBuilder.clonePricingConfig(record.pricing) : undefined,
      approvalRequired: record.approvalRequired === true,
      policiesEnabled: record.policiesEnabled === true,
      policies: (record.policies ?? []).map(item => ({ ...item })),
      slotTemplates: this.cloneSlotTemplates(record.slotTemplates) ?? [],
      nextSlot: record.nextSlot ? { ...record.nextSlot } : null,
      upcomingSlots: (record.upcomingSlots ?? []).map(item => ({ ...item })),
      checkoutBasket: ActivityEventDetailDTO.cloneCheckoutBasket(record.checkoutBasket),
      topics: [...(record.topics ?? [])],
      subEventsEnabled: record.subEventsEnabled !== false,
      subEventDefinitions: (record.subEventDefinitions ?? []).map(item => ({
        ...item,
        pricing: item.pricing ? SeedPricingBuilder.clonePricingConfig(item.pricing) : item.pricing
      })),
      subEvents: ActivityEventDetailDTO.normalizeSubEvents(record.subEvents ?? []),
      currentStage: record.currentStage ? { ...record.currentStage } : null
    };
  }

  static buildRecordKey(
    userId: string,
    type: ActivityEventRepositoryItemType,
    sourceId: string
  ): string {
    return `${userId}:${type}:${sourceId}`;
  }

  private static buildCreatorUserIdByEventId(options: {
    invitationsByUser: Record<string, readonly ActivityInvitationSeedItem[]>;
    eventsByUser: Record<string, readonly ActivityEventSeedItem[]>;
    hostingByUser: Record<string, readonly ActivityHostingSeedItem[]>;
  }): Map<string, string> {
    const map = new Map<string, string>();
    for (const [userId, items] of Object.entries(options.hostingByUser)) {
      for (const item of items) {
        map.set(item.id, item.creatorUserId?.trim() || userId);
      }
    }
    for (const [userId, items] of Object.entries(options.eventsByUser)) {
      for (const item of items) {
        const explicitCreatorUserId = item.creatorUserId?.trim() || '';
        if (explicitCreatorUserId) {
          map.set(item.id, explicitCreatorUserId);
          continue;
        }
        if (item.isAdmin && !map.has(item.id)) {
          map.set(item.id, userId);
        }
      }
    }
    return map;
  }

  private static resolveInvitationCreatorUserId(
    item: ActivityInvitationSeedItem,
    inviteeUserId: string,
    creatorUserIdByEventId: Map<string, string>
  ): string {
    const byEventId = creatorUserIdByEventId.get(item.id)?.trim() ?? '';
    if (byEventId) {
      return byEventId;
    }
    const normalizedInviter = ActivityUtils.normalizeText(item.inviter);
    if (normalizedInviter) {
      const exactMatch = DEMO_MEMBERS.find(user => ActivityUtils.normalizeText(user.name) === normalizedInviter);
      if (exactMatch) {
        return exactMatch.id;
      }
      const firstNameMatch = DEMO_MEMBERS.find(user =>
        ActivityUtils.normalizeText(user.name.split(/\s+/, 1)[0]) === normalizedInviter
      );
      if (firstNameMatch) {
        return firstNameMatch.id;
      }
    }
    const avatarInitials = item.avatar?.trim() || ActivityUtils.initialsFromText(item.inviter);
    if (avatarInitials) {
      const initialsMatch = DEMO_MEMBERS.find(user => user.initials === avatarInitials && user.id !== inviteeUserId);
      if (initialsMatch) {
        return initialsMatch.id;
      }
    }
    const fallbackCandidates = DEMO_MEMBERS.filter(user => user.id !== inviteeUserId);
    const fallbackIndex = Math.abs(ActivityUtils.hashText(`invitation-creator:${inviteeUserId}:${item.id}:${item.inviter}`))
      % fallbackCandidates.length;
    return fallbackCandidates[fallbackIndex].id;
  }

  private static buildRecord(record: Pick<
    ActivityEventRecord,
    | 'id'
    | 'userId'
    | 'type'
    | 'avatar'
    | 'title'
    | 'subtitle'
    | 'timeframe'
    | 'inviter'
    | 'unread'
    | 'activity'
    | 'status'
    | 'trashedAtIso'
    | 'creatorUserId'
  > & {
    adminIds: string[];
    seed: ActivityEventSeedOverrides;
  }): SeedEventRecord {
    const decorations = this.buildRecordDecorations(record);
    const lifecycle = record.type === 'invitations' ? undefined : LIFECYCLE_STATUS.get(record.id);
    return {
      ...record,
      ...decorations,
      adminIds: this.uniqueStrings([...record.adminIds, decorations.creatorUserId]),
      status: lifecycle ?? record.status ?? 'A',
      statusBeforeSuppression: lifecycle ? 'A' : null,
      timeframe: this.buildSeededTimeframeLabel({
        hint: record.timeframe,
        startAtIso: decorations.startAtIso,
        endAtIso: decorations.endAtIso,
        frequency: decorations.frequency,
        slotTemplates: decorations.slotTemplates
      })
    };
  }

  private static buildRecordDecorations(record: Pick<
    ActivityEventRecord,
    | 'id'
    | 'title'
    | 'subtitle'
    | 'type'
    | 'userId'
    | 'activity'
    | 'status'
    | 'creatorUserId'
    | 'timeframe'
  > & {
    seed: ActivityEventSeedOverrides;
  }): Omit<
    SeedEventRecord,
    | 'adminIds'
    | 'id'
    | 'userId'
    | 'type'
    | 'avatar'
    | 'title'
    | 'subtitle'
    | 'timeframe'
    | 'inviter'
    | 'unread'
    | 'activity'
    | 'status'
    | 'trashedAtIso'
  > {
    const creator = this.resolveCreatorUser(record.creatorUserId);
    const requestedFrequency = record.seed.frequency?.trim() || this.parseFrequencyFromTimeframe(record.timeframe ?? '');
    const isGeneratedSeed = record.seed.generated === true;
    const startAtIso = isGeneratedSeed
      ? (this.normalizeGeneratedSeedDateTime(record.seed.startAt) || this.resolveStartAtIso(record))
      : (this.rebaseSeedDateTime(record.seed.startAt) || this.resolveStartAtIso(record));
    const endAtIso = isGeneratedSeed
      ? (this.normalizeGeneratedSeedDateTime(record.seed.endAt) || this.resolveEndAtIso(record, startAtIso))
      : (this.rebaseSeedDateTime(record.seed.endAt) || this.resolveEndAtIso(record, startAtIso));
    const distanceKm = Number.isFinite(record.seed.distanceKm)
      ? Math.max(0, Number(record.seed.distanceKm))
      : this.resolveDistanceKm(record);
    const visibility = record.seed.visibility ?? this.resolveVisibility(record);
    const blindMode = record.seed.blindMode ?? this.resolveBlindMode(record);
    const capacityRange = this.resolveCapacityRange(record);
    const acceptedMemberUserIds = this.uniqueStrings(record.seed.acceptedMemberUserIds);
    const pendingMemberUserIds = this.uniqueStrings(record.seed.pendingMemberUserIds);
    const candidates = { acceptedMemberUserIds, pendingMemberUserIds };
    if (!acceptedMemberUserIds.length || !pendingMemberUserIds.length) {
      const seeded = this.buildSeededMemberIds(record, startAtIso, distanceKm, creator);
      if (!acceptedMemberUserIds.length) candidates.acceptedMemberUserIds = seeded.acceptedMemberUserIds;
      if (!pendingMemberUserIds.length) candidates.pendingMemberUserIds = seeded.pendingMemberUserIds;
    }
    const rawMembers = this.normalizeDirectEventMembers(record, candidates);
    const compactMemberCounts = this.resolveCompactSeedMemberCounts(record, rawMembers);
    const preserveExplicitAcceptedMembers = acceptedMemberUserIds.length > 0;
    const preserveExplicitPendingMembers = pendingMemberUserIds.length > 0;
    const compactAcceptedMemberUserIds = preserveExplicitAcceptedMembers
      ? rawMembers.acceptedMemberUserIds
      : rawMembers.acceptedMemberUserIds.slice(0, compactMemberCounts.acceptedMembers);
    const members = {
      acceptedMemberUserIds: compactAcceptedMemberUserIds,
      pendingMemberUserIds: rawMembers.pendingMemberUserIds
        .slice(0, preserveExplicitPendingMembers
          ? rawMembers.pendingMemberUserIds.length
          : compactMemberCounts.pendingMembers)
    };
    const acceptedMembers = members.acceptedMemberUserIds.length;
    const pendingMembers = members.pendingMemberUserIds.length;
    const capacityMin = this.normalizeCount(record.seed.capacityMin) ?? this.normalizeCount(capacityRange.min);
    const capacityMax = this.normalizeCount(record.seed.capacityMax) ?? this.normalizeCount(capacityRange.max);
    const capacityTotal = Math.max(
      acceptedMembers,
      this.normalizeCount(record.seed.capacityTotal) ?? this.resolveCompactSeedCapacityTotal(record, acceptedMembers, pendingMembers)
    );
    const slotTemplates = this.cloneRebasedSlotTemplates(record.seed.slotTemplates) ?? [];
    const slotsEnabled = record.seed.slotsEnabled === true && slotTemplates.length > 0;
    const frequency = slotsEnabled ? requestedFrequency : 'One-time';
    const explicitTopics = this.uniqueStrings(record.seed.topics);
    const topics = explicitTopics.length > 0
      ? explicitTopics
      : this.buildSeededTopics(record.id, record.title, record.subtitle);
    const mode = record.seed.mode;
    const explicitSubEventDefinitions = this.cloneSubEventDefinitions(record.seed.subEventDefinitions) ?? [];
    const subEventDefinitions = mode === 'Mingle'
      ? []
      : (explicitSubEventDefinitions.length > 0
        ? explicitSubEventDefinitions
        : SeedEventBuilder.buildSeededSubEventDefinitionsForEvent(record, startAtIso, endAtIso, capacityRange.max));
    const subEventsEnabled = record.seed.subEventsEnabled ?? subEventDefinitions.length > 0;
    const subEvents = subEventsEnabled
      ? this.buildSeededSubEventsFromDefinitions(subEventDefinitions, {
          id: record.id,
          startAtIso,
          endAtIso,
          acceptedMembers,
          pendingMembers,
          capacityMax,
          creatorUserId: creator.id
        })
      : [];
    const rating = Number.isFinite(record.seed.rating)
      ? Number(record.seed.rating)
      : this.buildSeededRating(record.id, record.title, record.type);
    const location = record.seed.location?.trim() || this.buildSeededLocation(record, creator);
    const ticketing = record.seed.ticketing ?? this.resolveTicketing(record);
    const approvalRequired = record.seed.approvalRequired === true;
    return {
      creatorUserId: creator.id,
      creatorName: creator.name,
      creatorInitials: creator.initials,
      creatorGender: creator.gender,
      creatorCity: creator.city,
      visibility,
      blindMode,
      startAtIso,
      endAtIso,
      distanceKm,
      imageUrl: record.seed.imageUrl?.trim() || this.buildRecordImageUrl(record),
      sourceLink: record.seed.sourceLink?.trim() || this.buildRecordSourceLink(record),
      location,
      locationCoordinates: this.cloneLocationCoordinates(record.seed.locationCoordinates)
        ?? this.cloneLocationCoordinates(creator.locationCoordinates)
        ?? this.resolveRecordLocationCoordinates(record, creator, location),
      capacityMin,
      capacityMax,
      capacityTotal,
      autoInviter: record.seed.autoInviter ?? this.resolveAutoInviter(record),
      frequency,
      ticketing,
      approvalRequired,
      pricing: record.seed.pricing
        ? this.rebasePricingConfig(record.seed.pricing)
        : SeedPricingBuilder.createSamplePricingConfig(ticketing ? 'hybrid' : 'fixed'),
      policiesEnabled: record.seed.policiesEnabled === true,
      policies: this.clonePolicies(record.seed.policies) ?? [],
      slotsEnabled,
      slotTemplates,
      parentEventId: null,
      slotTemplateId: null,
      generated: isGeneratedSeed,
      eventType: 'main',
      nextSlot: null,
      upcomingSlots: [],
      acceptedMembers,
      pendingMembers,
      acceptedMemberUserIds: [...members.acceptedMemberUserIds],
      pendingMemberUserIds: [...members.pendingMemberUserIds],
      invitedMemberUserIds: record.type === 'invitations'
        ? [...members.pendingMemberUserIds]
        : [],
      pendingRequestMemberUserIds: record.type === 'invitations'
        ? []
        : [...members.pendingMemberUserIds],
      topics,
      subEventsEnabled,
      subEventDefinitions,
      subEvents,
      mode: mode ?? SeedEventBuilder.inferredEventModeFromDefinitions(subEventDefinitions),
      mingleConfiguration: mode === 'Mingle'
        ? ActivityEventDetailDTO.normalizeMingleConfiguration(record.seed.mingleConfiguration)
        : null,
      currentStage: tournamentCurrentStageFromSubEvents(subEvents),
      rating,
      boost: Number.isFinite(record.seed.boost)
        ? Number(record.seed.boost)
        : this.buildSeededBoost(record.id, record.title, record.type),
      affinity: Number.isFinite(record.seed.affinity)
        ? Math.max(0, Math.trunc(Number(record.seed.affinity)))
        : this.resolveEventAffinity({
          id: record.id,
          title: record.title,
          subtitle: record.subtitle,
          topics,
          visibility,
          blindMode,
          rating,
          acceptedMembers,
          capacityTotal
        }, creator, members.acceptedMemberUserIds)
    };
  }

  private static resolveEventAffinity(
    event: Parameters<typeof ActivityUtils.resolveEventAffinity>[0],
    creator: UserDto,
    acceptedIds: readonly string[]
  ): number {
    // The host contributes separately, including when also in the accepted roster.
    const participants = [creator];
    for (const id of acceptedIds) {
      const member = DEMO_MEMBERS_BY_ID.get(id);
      if (member) participants.push(member);
    }
    const total = participants.reduce((sum, user) => sum + (user.affinity ?? UserAffinityBuilder.resolveUserAffinity(user)), 0);
    const tokens = participants.flatMap(user => [
      user.city, user.physique, ...user.languages, user.horoscope, user.gender, user.hostTier, user.traitLabel
    ]);
    return ActivityUtils.resolveEventAffinity(event, tokens) + Math.round(total / participants.length);
  }

  private static resolveCreatorUser(userId: string): UserDto {
    return DEMO_MEMBERS_BY_ID.get(userId) ?? DEMO_MEMBERS[0];
  }

  private static recordSeedKey(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title'>
  ): string {
    return `${record.type}:${record.userId}:${record.id}:${record.title}`;
  }

  private static resolveStartAtIso(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title'>
  ): string {
    const seed = ActivityUtils.hashText(`event-start:${this.recordSeedKey(record)}`);
    const monthIndex = record.type === 'invitations' ? 1 : 2;
    const day = 1 + (seed % 28);
    const hourBase = record.type === 'hosting' ? 17 : record.type === 'invitations' ? 15 : 9;
    const hourSpan = record.type === 'hosting' ? 5 : record.type === 'invitations' ? 6 : 10;
    const hour = hourBase + ((seed >> 3) % hourSpan);
    const minute = ((seed >> 7) % 4) * 15;
    const start = new Date(2026, monthIndex, day, hour, minute);
    return this.rebaseSeedDateTime(start) ?? UiDateUtils.toIsoDateTimeLocal(start);
  }

  private static resolveEndAtIso(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title'>,
    startAtIso: string
  ): string {
    const startAt = new Date(startAtIso);
    if (Number.isNaN(startAt.getTime())) {
      return UiDateUtils.toIsoDateTimeLocal(UiDateUtils.anchorDate(environment.bootstrapOffsetInDays));
    }
    const seed = ActivityUtils.hashText(`event-duration:${this.recordSeedKey(record)}`);
    const durationMinutes = 90 + ((seed % 5) * 30);
    return UiDateUtils.toIsoDateTimeLocal(new Date(startAt.getTime() + (durationMinutes * 60 * 1000)));
  }

  private static resolveDistanceKm(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title'>
  ): number {
    const seed = ActivityUtils.hashText(`event-distance:${this.recordSeedKey(record)}`);
    const baseDistance = record.type === 'hosting' ? 4 : record.type === 'invitations' ? 2 : 6;
    const distance = baseDistance + (seed % 24) + (((seed >> 5) % 10) / 10);
    return Math.round(distance * 10) / 10;
  }

  private static resolveVisibility(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title'>
  ): ActivityEventRecord['visibility'] {
    const seed = ActivityUtils.hashText(`event-visibility:${this.recordSeedKey(record)}`);
    if (record.type === 'hosting') {
      return seed % 4 === 0 ? 'Friends only' : 'Invitation only';
    }
    const variants: ActivityEventRecord['visibility'][] = ['Public', 'Friends only', 'Invitation only'];
    return variants[seed % variants.length];
  }

  private static resolveBlindMode(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title'>
  ): ActivityEventRecord['blindMode'] {
    const seed = ActivityUtils.hashText(`event-blind-mode:${this.recordSeedKey(record)}`);
    return seed % 5 === 0 ? 'Blind Event' : 'Open Event';
  }

  private static resolveCapacityRange(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title' | 'activity'>
  ): { min: number; max: number } {
    const seed = ActivityUtils.hashText(`event-capacity:${this.recordSeedKey(record)}`);
    const maxBase = record.type === 'hosting' ? 16 : record.type === 'invitations' ? 6 : 10;
    const max = maxBase + (seed % 22) + Math.max(0, Math.trunc(Number(record.activity) || 0));
    const minRatio = record.type === 'invitations'
      ? 0.35 + (((seed >> 4) % 2) * 0.1)
      : 0.45 + (((seed >> 4) % 3) * 0.08);
    const min = Math.max(0, Math.min(max, Math.floor(max * minRatio)));
    return { min, max };
  }

  private static resolveCompactSeedMemberCounts(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title' | 'activity'>,
    members: { acceptedMemberUserIds: string[]; pendingMemberUserIds: string[] }
  ): { acceptedMembers: number; pendingMembers: number } {
    const acceptedMax = Math.max(0, members.acceptedMemberUserIds.length);
    const pendingMax = Math.max(0, members.pendingMemberUserIds.length);
    if (acceptedMax === 0 && pendingMax === 0) {
      return {
        acceptedMembers: 0,
        pendingMembers: 0
      };
    }

    const seed = ActivityUtils.hashText(`compact-member-count:${this.recordSeedKey(record)}:${record.activity}`);
    const invitation = record.type === 'invitations';
    const acceptedTarget = invitation
      ? Math.min(acceptedMax, 1 + (seed % 2))
      : Math.min(acceptedMax, 1 + ((seed % 5) === 0 ? 1 : 0));
    const pendingTarget = invitation
      ? Math.min(pendingMax, 1)
      : ((seed % 9) === 0 ? Math.min(pendingMax, 1) : 0);

    return {
      acceptedMembers: acceptedTarget,
      pendingMembers: pendingTarget
    };
  }

  private static resolveCompactSeedCapacityTotal(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title' | 'activity'>,
    acceptedMembers: number,
    pendingMembers: number
  ): number {
    const seed = ActivityUtils.hashText(`compact-capacity:${this.recordSeedKey(record)}:${record.activity}`);
    const invitation = record.type === 'invitations';
    const memberFloor = Math.max(acceptedMembers, acceptedMembers + Math.min(pendingMembers, 1), invitation ? 2 : 1);
    if (!invitation && acceptedMembers > 0 && (seed % 6) === 0) {
      return acceptedMembers;
    }
    if (invitation) {
      return Math.max(memberFloor, 2 + (seed % 3));
    }
    return Math.max(memberFloor, acceptedMembers + 1 + ((seed >> 3) % 4));
  }

  private static normalizeDirectEventMembers(
    record: Pick<ActivityEventRecord, 'type' | 'userId'>,
    members: { acceptedMemberUserIds: string[]; pendingMemberUserIds: string[] }
  ): { acceptedMemberUserIds: string[]; pendingMemberUserIds: string[] } {
    const ownerUserId = record.userId.trim();
    const normalizedAcceptedMemberUserIds = members.acceptedMemberUserIds;
    const accepted = new Set(normalizedAcceptedMemberUserIds);
    const normalizedPendingMemberUserIds = members.pendingMemberUserIds.filter(userId => !accepted.has(userId));
    if (record.type === 'invitations') {
      return {
        acceptedMemberUserIds: normalizedAcceptedMemberUserIds,
        pendingMemberUserIds: normalizedPendingMemberUserIds
      };
    }
    const ownerHasExplicitAcceptedMembership = accepted.has(ownerUserId);
    const ownerHasExplicitPendingMembership = !ownerHasExplicitAcceptedMembership
      && normalizedPendingMemberUserIds.includes(ownerUserId);
    const acceptedMemberUserIds = normalizedAcceptedMemberUserIds
      .filter(userId => userId !== ownerUserId);
    const pendingMemberUserIds = normalizedPendingMemberUserIds
      .filter(userId => userId !== ownerUserId);
    if (record.type !== 'events' || !ownerUserId) {
      return {
        acceptedMemberUserIds,
        pendingMemberUserIds
      };
    }
    if (ownerHasExplicitPendingMembership) {
      return {
        acceptedMemberUserIds,
        pendingMemberUserIds: [ownerUserId, ...pendingMemberUserIds]
      };
    }
    return {
      acceptedMemberUserIds: [ownerUserId, ...acceptedMemberUserIds],
      pendingMemberUserIds
    };
  }

  private static buildRecordImageUrl(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title'>
  ): string {
    return demoEventPlaceholderUrl(`demo-event-${record.type}:${record.userId}:${record.id}`);
  }

  private static buildRecordSourceLink(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId'>
  ): string {
    const typeSegment = record.type === 'hosting' ? 'hosting' : record.type === 'invitations' ? 'invitation' : 'event';
    return `https://example.com/${typeSegment}/${encodeURIComponent(record.userId)}/${encodeURIComponent(record.id)}`;
  }

  private static buildSeededLocation(
    record: Pick<ActivityEventRecord, 'id' | 'title' | 'type'>,
    creator: UserDto
  ): string {
    const city = creator.city.trim() || 'Austin';
    const title = record.title.trim() || 'Event';
    if (record.type === 'hosting') {
      return `${city} host venue`;
    }
    if (record.type === 'invitations') {
      return `${city} meetup point`;
    }
    return `${title} · ${city}`;
  }

  private static resolveRecordLocationCoordinates(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title'>,
    creator: UserDto,
    location: string
  ): LocationCoordinates {
    return SeedUserBuilder.resolveDemoLocationCoordinates(
      creator.city || 'Austin',
      `event-location:${this.recordSeedKey(record)}:${location}`
    );
  }

  private static resolveAutoInviter(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title'>
  ): boolean {
    const seed = ActivityUtils.hashText(`event-auto-inviter:${this.recordSeedKey(record)}`);
    return record.type !== 'invitations' && (seed % 4 === 0);
  }

  private static resolveTicketing(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title'>
  ): boolean {
    const seed = ActivityUtils.hashText(`event-ticketing:${this.recordSeedKey(record)}`);
    if (record.type === 'invitations') {
      return false;
    }
    return (seed % 3) === 0;
  }

  private static buildSeededMemberIds(
    record: Pick<ActivityEventRecord, 'id' | 'type' | 'userId' | 'title' | 'subtitle' | 'activity'>,
    startAtIso: string,
    distanceKm: number,
    creator: UserDto
  ): { acceptedMemberUserIds: string[]; pendingMemberUserIds: string[] } {
    if (record.type === 'invitations') {
      const invitee = this.resolveCreatorUser(record.userId);
      const seed = ActivityUtils.hashText(`invitation-members:${this.recordSeedKey(record)}:${creator.id}:${invitee.id}`);
      const acceptedTarget = 1 + (seed % 3);
      const pendingTarget = Math.max(1, 1 + ((seed >> 3) % 2));
      const candidates = DEMO_MEMBERS
        .filter(user => user.id !== invitee.id && user.id !== creator.id)
        .map(({ id }) => ({ id, rank: ActivityUtils.hashText(`invitation-member:${record.id}:${id}`) }))
        .sort((left, right) => left.rank - right.rank)
        .slice(0, acceptedTarget + pendingTarget - 2)
        .map(user => user.id);
      return {
        acceptedMemberUserIds: [creator.id, ...candidates.slice(0, acceptedTarget - 1)],
        pendingMemberUserIds: [
          ...(invitee.id === creator.id ? [] : [invitee.id]), ...candidates.slice(acceptedTarget - 1)
        ]
      };
    }
    const seed = ActivityUtils.hashText(`event-members:${this.recordSeedKey(record)}:${startAtIso}:${Math.round(distanceKm)}`);
    const acceptedTarget = 1 + ((seed % 5) === 0 ? 1 : 0);
    const pendingTarget = (seed % 9) === 0 ? 1 : 0;
    const activeUserId = record.type === 'events'
      ? record.userId || creator.id
      : creator.id;
    const members = SeedEventBuilder.seededEventMemberIds(
      record.id,
      Math.max(acceptedTarget + pendingTarget, 1),
      DEMO_MEMBERS,
      activeUserId
    );
    return {
      acceptedMemberUserIds: members.slice(0, acceptedTarget),
      pendingMemberUserIds: members.slice(acceptedTarget, acceptedTarget + pendingTarget)
    };
  }

  private static buildSeededTopics(id: string, title: string, subtitle: string): string[] {
    const pool = Array.from(new Set(APP_STATIC_DATA.interestOptionGroups.flatMap(group => group.options)));
    if (pool.length === 0) {
      return [];
    }
    const seed = ActivityUtils.hashText(`${id}:${title}:${subtitle}`);
    const count = 2 + (seed % 2);
    const topics = new Set<string>();
    for (let index = 0; index < pool.length && topics.size < count; index += 1) {
      topics.add(pool[(seed + index * 3) % pool.length]);
    }
    return [...topics];
  }

  private static buildSeededRating(id: string, title: string, type: ActivityEventRepositoryItemType): number {
    const seed = ActivityUtils.hashText(`${type}:${id}:${title}`);
    return 6 + ((seed % 35) / 10);
  }

  private static buildSeededBoost(id: string, title: string, type: ActivityEventRepositoryItemType): number {
    const seed = ActivityUtils.hashText(`${type}:${id}:${title}`);
    return 50 + (seed % 51);
  }

  private static extractSeedOverrides(item: Partial<ActivityEventSeedItem>): ActivityEventSeedOverrides {
    return {
      startAt: item.startAt,
      endAt: item.endAt,
      distanceKm: item.distanceKm,
      autoInviter: item.autoInviter,
      frequency: item.frequency,
      ticketing: item.ticketing,
      approvalRequired: item.approvalRequired,
      visibility: item.visibility,
      blindMode: item.blindMode,
      imageUrl: item.imageUrl,
      sourceLink: item.sourceLink,
      location: item.location,
      locationCoordinates: this.cloneLocationCoordinates(item.locationCoordinates) ?? undefined,
      capacityMin: item.capacityMin,
      capacityMax: item.capacityMax,
      capacityTotal: item.capacityTotal,
      acceptedMemberUserIds: item.acceptedMemberUserIds ? [...item.acceptedMemberUserIds] : undefined,
      pendingMemberUserIds: item.pendingMemberUserIds ? [...item.pendingMemberUserIds] : undefined,
      pricing: item.pricing && SeedPricingBuilder.clonePricingConfig(item.pricing),
      policiesEnabled: item.policiesEnabled === true,
      policies: this.clonePolicies(item.policies) ?? undefined,
      slotsEnabled: item.slotsEnabled,
      slotTemplates: this.cloneSlotTemplates(item.slotTemplates),
      topics: item.topics,
      subEventsEnabled: item.subEventsEnabled,
      subEventDefinitions: this.cloneSubEventDefinitions(item.subEventDefinitions),
      mode: item.mode,
      mingleConfiguration: item.mingleConfiguration && ActivityEventDetailDTO.normalizeMingleConfiguration(item.mingleConfiguration),
      rating: item.rating,
      boost: item.boost,
      affinity: item.affinity,
      generated: item.generated
    };
  }

  private static uniqueStrings(values: readonly string[] | undefined): string[] {
    return Array.from(new Set((values ?? []).map(value => value?.trim()).filter(Boolean)));
  }

  private static cloneSubEventDefinitions(
    items: readonly ContractTypes.SubEventDefinitionDTO[] | undefined
  ): ContractTypes.SubEventDefinitionDTO[] | undefined {
    if (!Array.isArray(items)) {
      return undefined;
    }
    return items.map(item => ({
      ...item,
      pricing: item.pricing ? SeedPricingBuilder.clonePricingConfig(item.pricing) : item.pricing
    }));
  }

  private static clonePolicies(items: readonly ContractTypes.EventPolicyDTO[] | undefined): ContractTypes.EventPolicyDTO[] | undefined {
    if (!Array.isArray(items)) {
      return undefined;
    }
    return items.map(item => ({
      ...item,
      subEventDefinitions: this.cloneSubEventDefinitions(item.subEventDefinitions) ?? item.subEventDefinitions
    }));
  }

  static rebaseSeedDateTime(value: string | Date | null | undefined): string | undefined {
    return UiDateUtils.rebaseDateTime(value, SEED_SCHEDULE_REFERENCE_DATE, environment.bootstrapOffsetInDays);
  }

  private static normalizeGeneratedSeedDateTime(value: string | Date | null | undefined): string | undefined {
    const parsed = UiDateUtils.parseDate(value);
    if (!parsed) {
      return undefined;
    }
    return UiDateUtils.toIsoDateTimeLocal(parsed);
  }

  private static buildSeededTimeframeLabel(options: {
    hint?: string | null;
    startAtIso: string;
    endAtIso: string;
    frequency?: string | null;
    slotTemplates?: readonly ContractTypes.EventSlotTemplateDTO[] | null;
  }): string {
    const startAt = UiDateUtils.parseDate(options.startAtIso);
    const endAt = UiDateUtils.parseDate(options.endAtIso);
    if (!startAt || !endAt) {
      return `${options.hint ?? ''}`.trim() || 'Date unavailable';
    }
    const frequency = `${options.frequency ?? this.parseFrequencyFromTimeframe(options.hint ?? '')}`.trim();
    const normalizedFrequency = frequency.toLowerCase();
    const hasMultipleSlots = (options.slotTemplates?.length ?? 0) > 1;
    const dateLabel = UiDateUtils.shortMonthDayLabel(startAt);

    if (normalizedFrequency === 'weekly') {
      const weekdayLabel = startAt.toLocaleDateString('en-US', { weekday: 'short' });
      return hasMultipleSlots
        ? `Every ${weekdayLabel} · ${dateLabel} - ${UiDateUtils.shortMonthDayLabel(endAt)}`
        : `Every ${weekdayLabel} · ${UiDateUtils.clockTimeLabel(startAt)}`;
    }

    if (normalizedFrequency === 'bi-weekly' || normalizedFrequency === 'biweekly') {
      const weekdayLabel = startAt.toLocaleDateString('en-US', { weekday: 'short' });
      return `Every 2nd ${weekdayLabel} · ${UiDateUtils.clockTimeLabel(startAt)}`;
    }

    if (normalizedFrequency === 'monthly') {
      return `Monthly · ${this.describeMonthlyOccurrence(startAt)} · ${UiDateUtils.clockTimeLabel(startAt)}`;
    }

    if (normalizedFrequency === 'daily') {
      return `Daily · ${UiDateUtils.clockTimeLabel(startAt)}`;
    }

    if (normalizedFrequency === 'yearly' || normalizedFrequency === 'annual') {
      return `Yearly · ${dateLabel}`;
    }

    if (hasMultipleSlots) {
      return `${dateLabel} · multiple slots`;
    }

    if (endAt.getTime() - startAt.getTime() >= (24 * 60 * 60 * 1000)) {
      return `${dateLabel} - ${UiDateUtils.shortMonthDayLabel(endAt)}`;
    }

    return `${dateLabel} · ${UiDateUtils.clockTimeLabel(startAt)} - ${UiDateUtils.clockTimeLabel(endAt)}`;
  }

  private static cloneRebasedSlotTemplates(
    items: readonly ContractTypes.EventSlotTemplateDTO[] | undefined
  ): ContractTypes.EventSlotTemplateDTO[] | undefined {
    if (!Array.isArray(items)) {
      return undefined;
    }
    return items.map(item => ({
      ...item,
      startAt: this.rebaseSeedDateTime(item.startAt) ?? item.startAt,
      overrideDate: item.overrideDate ? (this.rebaseSeedDateTime(item.overrideDate) ?? item.overrideDate) : item.overrideDate,
      subEventDefinitions: this.cloneSubEventDefinitions(item.subEventDefinitions) ?? item.subEventDefinitions
    }));
  }

  private static rebasePricingConfig(value: ContractTypes.PricingConfig): ContractTypes.PricingConfig {
    const pricing = SeedPricingBuilder.clonePricingConfig(value);
    pricing.slotOverrides = pricing.slotOverrides.map(item => ({
      ...item,
      startAt: this.rebaseSeedDateTime(item.startAt) ?? item.startAt,
      endAt: this.rebaseSeedDateTime(item.endAt) ?? item.endAt
    }));
    return pricing;
  }

  private static cloneSlotTemplates(
    items: readonly ContractTypes.EventSlotTemplateDTO[] | undefined
  ): ContractTypes.EventSlotTemplateDTO[] | undefined {
    if (!Array.isArray(items)) {
      return undefined;
    }
    return items.map(item => ({ ...item }));
  }

  private static normalizeCount(value: number | null | undefined): number | null {
    if (!Number.isFinite(value)) {
      return null;
    }
    return Math.max(0, Math.trunc(Number(value)));
  }

  private static parseFrequencyFromTimeframe(timeframe: string): string {
    const normalized = timeframe.toLowerCase();
    if (normalized.includes('2nd') || normalized.includes('bi-weekly') || normalized.includes('biweekly')) {
      return 'Bi-weekly';
    }
    if (normalized.includes('every')) {
      return 'Weekly';
    }
    if (normalized.includes('monthly')) {
      return 'Monthly';
    }
    if (normalized.includes('yearly') || normalized.includes('annual')) {
      return 'Yearly';
    }
    if (normalized.includes('daily')) {
      return 'Daily';
    }
    return 'One-time';
  }

  private static describeMonthlyOccurrence(value: Date): string {
    const weekday = value.toLocaleDateString('en-US', { weekday: 'short' });
    const occurrence = Math.floor((value.getDate() - 1) / 7);
    const labels = ['First', 'Second', 'Third', 'Fourth', 'Fifth'] as const;
    return `${labels[occurrence]} ${weekday}`;
  }

  private static cloneLocationCoordinates(
    value: LocationCoordinates | null | undefined
  ): LocationCoordinates | null {
    if (!value || !Number.isFinite(value.latitude) || !Number.isFinite(value.longitude)) {
      return null;
    }
    return {
      latitude: value.latitude,
      longitude: value.longitude
    };
  }
}
