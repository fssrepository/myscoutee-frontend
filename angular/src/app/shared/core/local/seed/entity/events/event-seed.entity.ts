import type { LocationCoordinates } from '../../../../contracts/accounts/workspace-user.interface';
import type {
  ActivityEventStatus,
  MingleConfigurationDTO,
  SubEventDefinitionDTO
} from '../../../../contracts/common/activity.interface';
import type {
  EventBlindMode,
  EventPolicyDTO,
  EventRecordKind,
  EventSlotOccurrenceDTO,
  EventSlotTemplateDTO,
  EventMode
} from '../../../../contracts/events/event.interface';
import type { ActivityPendingReason, EventVisibility } from '../../../../common/workspace-constants';
import type { PricingConfig } from '../../../../contracts/payments/pricing.interface';

export interface SeedActivityDateTimeRange {
  startIso: string;
  endIso: string;
}

export interface ActivityInvitationSeedItem {
  id: string;
  status?: ActivityEventStatus;
  avatar: string;
  inviter: string;
  description: string;
  shortDescription?: string;
  when: string;
  unread: number;
  creatorUserId?: string;
  creatorName?: string;
  acceptedMembers?: number;
  pendingMembers?: number;
  capacityTotal?: number;
  capacityMin?: number | null;
  capacityMax?: number | null;
  acceptedMemberUserIds?: string[];
  pendingMemberUserIds?: string[];
  pendingReason?: ActivityPendingReason;
  startAt?: string;
  endAt?: string;
  distanceKm?: number;
  distanceMetersExact?: number;
  imageUrl?: string;
  sourceLink?: string;
  location?: string;
  locationCoordinates?: LocationCoordinates;
  topics?: string[];
  policies?: EventPolicyDTO[];
  policiesEnabled?: boolean;
  pricing?: PricingConfig | null;
}

export interface ActivityEventSeedItem {
  id: string;
  status?: ActivityEventStatus;
  avatar: string;
  title: string;
  shortDescription: string;
  timeframe: string;
  activity: number;
  isAdmin?: boolean;
  adminIds?: string[];
  creatorUserId?: string;
  creatorName?: string;
  startAt?: string;
  endAt?: string;
  distanceKm?: number;
  acceptedMembers?: number;
  pendingMembers?: number;
  capacityTotal?: number;
  acceptedMemberUserIds?: string[];
  pendingMemberUserIds?: string[];
  pendingReason?: ActivityPendingReason;
  visibility?: EventVisibility;
  blindMode?: EventBlindMode;
  imageUrl?: string;
  sourceLink?: string;
  location?: string;
  locationCoordinates?: LocationCoordinates;
  capacityMin?: number | null;
  capacityMax?: number | null;
  autoInviter?: boolean;
  frequency?: string;
  pricing?: PricingConfig | null;
  slotsEnabled?: boolean;
  slotTemplates?: EventSlotTemplateDTO[];
  parentEventId?: string | null;
  slotTemplateId?: string | null;
  generated?: boolean;
  eventType?: EventRecordKind;
  nextSlot?: EventSlotOccurrenceDTO | null;
  upcomingSlots?: EventSlotOccurrenceDTO[];
  topics?: string[];
  subEventsEnabled?: boolean;
  subEventDefinitions?: SubEventDefinitionDTO[];
  mode?: EventMode;
  mingleConfiguration?: MingleConfigurationDTO | null;
  policies?: EventPolicyDTO[];
  policiesEnabled?: boolean;
  rating?: number;
  boost?: number;
  affinity?: number;
  ticketing?: boolean;
  approvalRequired?: boolean;
}

export interface ActivityHostingSeedItem extends ActivityEventSeedItem {}
