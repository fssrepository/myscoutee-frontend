import type { UserRecord as SharedUserRecord, UsersRecordCollection as SharedUsers, UsersMemorySchema as SharedUsersSchema } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import type { UserChatCountersDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/accounts/user.interface';
import type { AffiliateRevenueDto } from '../../../../contracts/integrations/affiliate.interface';
import type { DetailPrivacy } from '../../../../common/workspace-constants';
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
  score?: number;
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

export interface UserChatCountersRecord extends UserChatCountersDto {
  event?: number;
  subEvent?: number;
  group?: number;
  service?: number;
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

export interface WorkspaceUserRecord extends Omit<SharedUserRecord, 'notificationDevices'> {
  gameSettings?: import('../../../../contracts/accounts/workspace-user.interface').UserGameSettings;
  menuCounters?: Record<string, number>;
  activeWorkspaceGroupId?: string | null;
  workspaceGroupId?: string;
  accountUserId?: string;
  following?: import('../../../../contracts/accounts/following.interface').FollowingState;
  feedCounters?: import('../../../../contracts/content/photo-feed.interface').PhotoFeedCounters;
  externalInvites?: {ownerType: 'event' | 'community'; entityId: string; token: string; createdAtIso: string}[];
  affiliateCode?: string;
  affiliateRegistrations?: { userId: string; registeredAtIso: string }[];
  affiliateReferrerUserId?: string;
  affiliateRevenue?: AffiliateRevenueDto;
  savedPaymentMethods?: import('../../../../contracts/payments/payment-method.interface').SavedPaymentMethodDto[];
  affiliatePayments?: Record<string, { paymentMethodId?: string; paymentStatus?:string; fulfillmentKind?:string; checkoutSessionId?:string; bookingStatus?:string; receiptNote?: string; receiptPayerName?: string; receiptRecipientName?: string; manualCash?: boolean; manualCashDeleted?: boolean; provider?: string; ownerId: string; currency: string; gross: number; refunded: number; eventBooking: boolean; sourceId?: string; recipientUserId?: string; createdAtIso?: string; bookingStartAtIso?: string; cancellationPolicy?: import('../../../../contracts/payments/pricing.interface').PricingCancellationPolicy; eventRefundEligible?: boolean; refundRequest?: { id: string; amount: number; target: number; status: 'pending' | 'approved'; requestedAtIso: string }; refundOperations?: { id: string; amount: number; createdAtIso: string }[] }>;
  age: number;
  birthday: string;
  height: string;
  physique: string;
  languages: string[];
  horoscope: string;
  statusText: string;
  hostTier: string;
  traitLabel: string;
  affinity?: number;
  profileDetails?: UserProfileDetailGroupRecord[];
  impressions?: UserImpressionsRecord;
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
    blockedCount?: number;
    chat?: UserChatCountersRecord;
    event?: UserEventCountersRecord;
    asset?: UserAssetCountersRecord;
    feedbackCounts?: UserFeedbackCountersRecord;
    adminJobs?: number;
    adminMetrics?: number;
  };
}

export type UsersRecordCollection = SharedUsers<WorkspaceUserRecord>;
export type UsersMemorySchema = SharedUsersSchema<WorkspaceUserRecord>;
