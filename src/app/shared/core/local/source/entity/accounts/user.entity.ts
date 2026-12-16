import type { DeviceRegistrationRecord } from './device-registration.entity';
import type {
  DetailPrivacy,
  ProfileStatus,
  UserGender
} from '../../../../common/constants';
import { APP_INDEXED_DB_KEYS } from '../../../../common/storage-scope';
import type { LocalIntegrationTokenRecord } from '../integrations/integration.entity';

export const USERS_TABLE_NAME = APP_INDEXED_DB_KEYS.users;


export interface UserLocationCoordinatesRecord {
  latitude: number;
  longitude: number;
}

export interface UserProfileDetailRowRecord {
  labelKey: string;
  value: string;
  privacy: DetailPrivacy;
  options: string[];
}

export interface UserProfileDetailGroupRecord {
  title: string;
  rows: UserProfileDetailRowRecord[];
}

export interface UserPersonalityTraitRecord {
  id: string;
  label: string;
  percent?: number;
  evidenceCount?: number;
  lastRatedAtIso?: string | null;
}

export interface UserImpressionsSectionRecord {
  unreadCount?: number;
  averageRating?: number;
  peopleMet?: number;
  totalEvents?: number;
  repeatCount?: number;
  noShowCount?: number;
  vibeBadges?: string[];
  personalityBadges?: string[];
  personalityTraits?: UserPersonalityTraitRecord[];
  categoryBadges?: string[];
}

export interface UserImpressionsRecord {
  host?: UserImpressionsSectionRecord;
  member?: UserImpressionsSectionRecord;
}

export interface UserEventCountersRecord {
  all?: number;
  active?: number;
  pending?: number;
  invitations?: number;
  hosting?: number;
  drafts?: number;
  watchlist?: number;
  trash?: number;
}

export interface UserChatCountersRecord {
  supportCases?: import('../../../../contracts/accounts/user.interface').UserSupportCaseCountersDto;
  all?: number;
  event?: number;
  subEvent?: number;
  group?: number;
  service?: number;
  appSupport?: number;
  contacts?: number;
  campaign?: number;
  cases?: number;
  groupSupport?: number;
}

export interface UserAssetCountersRecord {
  cars?: number;
  accommodation?: number;
  supplies?: number;
  tickets?: number;
  carsPending?: number;
  accommodationPending?: number;
  suppliesPending?: number;
}

export interface UserFeedbackCountersRecord {
  ownEvents?: number;
  pending?: number;
  feedbacked?: number;
  removed?: number;
}

export interface UserRecord {
  interfaceMode?: import('../../../../contracts/accounts/user.interface').InterfaceMode;
  menuCounters?: Record<string, number>;
  activeWorkspaceGroupId?: string | null;
  workspaceGroupId?: string;
  accountUserId?: string;
  following?: import('../../../../contracts/accounts/following.interface').FollowingState;
  feedCounters?: import('../../../../contracts/content/photo-feed.interface').PhotoFeedCounters;
  externalInvites?: {ownerType: 'event' | 'community'; entityId: string; token: string; createdAtIso: string}[];
  integrationTokens?: LocalIntegrationTokenRecord[];
  integrationAccess?: {
    revision: number;
    mcp: import('../../../../contracts/integrations/integration.interface').IntegrationAccessMode;
    clients: Record<string, import('../../../../contracts/integrations/integration.interface').IntegrationAccessMode>;
  };
  affiliateCode?: string;
  affiliateRegistrations?: { userId: string; registeredAtIso: string }[];
  affiliateReferrerUserId?: string;
  affiliateRevenue?: import('../../../../contracts/integrations/integration.interface').AffiliateRevenueDto;
  savedPaymentMethods?: import('../../../../contracts/payments/payment-method.interface').SavedPaymentMethodDto[];
  affiliatePayments?: Record<string, { paymentMethodId?: string; paymentStatus?:string; fulfillmentKind?:string; checkoutSessionId?:string; bookingStatus?:string; receiptNote?: string; receiptPayerName?: string; receiptRecipientName?: string; manualCash?: boolean; manualCashDeleted?: boolean; provider?: string; ownerId: string; currency: string; gross: number; refunded: number; eventBooking: boolean; sourceId?: string; recipientUserId?: string; createdAtIso?: string; bookingStartAtIso?: string; cancellationPolicy?: import('../../../../contracts/payments/pricing.interface').PricingCancellationPolicy; eventRefundEligible?: boolean; refundRequest?: { id: string; amount: number; target: number; status: 'pending' | 'approved'; requestedAtIso: string }; refundOperations?: { id: string; amount: number; createdAtIso: string }[] }>;
  devices?: DeviceRegistrationRecord[];
  id: string;
  name: string;
  age: number;
  birthday: string;
  city: string;
  height: string;
  physique: string;
  languages: string[];
  horoscope: string;
  initials: string;
  gender: UserGender;
  statusText: string;
  hostTier: string;
  traitLabel: string;
  completion: number;
  profileFormVersion?: number;
  headline: string;
  about: string;
  affinity?: number;
  locationCoordinates?: UserLocationCoordinatesRecord;
  partitionKey?: string;
  images?: string[];
  profileDetails?: UserProfileDetailGroupRecord[];
  impressions?: UserImpressionsRecord;
  status?: string;
  profileStatus: ProfileStatus;
  previousProfileStatus?: ProfileStatus | null;
  deletedAtIso?: string | null;
  admin?: boolean;
  operator?: boolean;
  notificationPreferences?: {
    muted?: boolean;
  };
  paymentTotals?: {
    outgoing: Record<string, number>;
    incoming: Record<string, number>;
    all: Record<string, number>;
  };
  activities: {
    game: number;
    chats: number;
    invitations: number;
    events: number;
    hosting: number;
    cars?: number;
    accommodation?: number;
    supplies?: number;
    tickets?: number;
    contacts?: number;
    feedback?: number;
    notifications?: number;
    paymentRefundsPending?: number;
    contactRequestsPending?: number;
    chat?: UserChatCountersRecord;
    event?: UserEventCountersRecord;
    asset?: UserAssetCountersRecord;
    feedbackCounts?: UserFeedbackCountersRecord;
    adminJobs?: number;
    adminMetrics?: number;
  };
}

export interface UsersRecordCollection {
  byId: Record<string, UserRecord>;
  ids: string[];
}

export type UsersMemorySchema = Record<typeof USERS_TABLE_NAME, UsersRecordCollection>;
