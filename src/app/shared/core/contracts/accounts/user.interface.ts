import type * as ActivityContracts from '../common/activity.interface';
import type * as AssetContracts from '../assets/asset.interface';
import type * as AppConstants from '../../common/constants';
import type * as ProfileContracts from './profile.interface';

export interface LocationCoordinates {
  latitude: number;
  longitude: number;
}

export interface AccountAuthProfileDto {
  id: string;
  name: string;
  email: string;
  initials: string;
  imageUrl?: string;
}

export type FirebaseAuthProvider = 'google' | 'facebook' | 'email';
export type FirebaseEmailAuthMode = 'sign-in' | 'create';

export interface FirebaseAuthRequestDto {
  provider: FirebaseAuthProvider;
  emailMode?: FirebaseEmailAuthMode;
  email?: string;
  password?: string;
}

export interface UserSessionLoginRequestDto {
  attemptId: string;
  provider?: string;
  email?: string;
  password?: string;
}

export interface AccountSessionDto {
  sessionId: string;
  accessToken: string;
  expiresAt: string;
  profile: AccountAuthProfileDto;
}

export interface UserSessionLoginResponseDto {
  session?: AccountSessionDto | null;
  accepted: boolean;
  existingSession: boolean;
  outcome: 'ACCEPTED' | 'BLOCKED_LIMIT' | string;
  activeSessionCount: number;
  /** -1 means the concurrent-session limit is disabled. */
  maxActiveSessions: number;
  message?: string | null;
}


export interface EntryConsentStateDto {
  version: string;
  accepted: boolean;
  acceptedAtIso: string;
}

export interface EntryConsentAuditRecordDto {
  tsIso: string;
  action: 'accepted' | 'rejected';
  version: string;
  source: 'entry';
  userAgent: string;
}

export interface UserPersonalityTraitDto {
  id: string;
  label: string;
  percent?: number;
  evidenceCount?: number;
  lastRatedAtIso?: string | null;
}

export interface UserImpressionsSectionDto {
  unreadCount?: number;
  averageRating?: number;
  peopleMet?: number;
  totalEvents?: number;
  repeatCount?: number;
  noShowCount?: number;
  vibeBadges?: string[];
  personalityBadges?: string[];
  personalityTraits?: UserPersonalityTraitDto[];
  categoryBadges?: string[];
}

export interface UserImpressionsDto {
  host?: UserImpressionsSectionDto;
  member?: UserImpressionsSectionDto;
}

export interface UserNotificationPreferencesDto {
  muted?: boolean;
}

export interface UserMenuCountersDto {
  game?: number;
  chats?: number;
  invitations?: number;
  events?: number;
  hosting?: number;
  cars?: number;
  accommodation?: number;
  supplies?: number;
  tickets?: number;
  contacts?: number;
  feedback?: number;
  notifications?: number;
  menuCounters?: Record<string, number>;
  paymentRefundsPending?: number;
  contactRequestsPending?: number;
  chat?: UserChatCountersDto;
  event?: UserEventCountersDto;
  asset?: UserAssetCountersDto;
  feedbackCounts?: UserFeedbackCountersDto;
  adminJobs?: number;
  adminMetrics?: number;
}

export interface UserMenuCounterDeltasDto {
  game?: number;
  chats?: number;
  invitations?: number;
  events?: number;
  hosting?: number;
  cars?: number;
  accommodation?: number;
  supplies?: number;
  tickets?: number;
  contacts?: number;
  feedback?: number;
  notifications?: number;
  menuCounters?: Record<string, number>;
  paymentRefundsPending?: number;
  contactRequestsPending?: number;
  chat?: UserChatCounterDeltasDto;
  event?: UserEventCounterDeltasDto;
  asset?: UserAssetCounterDeltasDto;
  feedbackCounts?: UserFeedbackCounterDeltasDto;
  adminJobs?: number;
  adminMetrics?: number;
}

export interface UserChatCountersDto {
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
  supportCases?: UserSupportCaseCountersDto;
}

export interface UserSupportCaseCountersDto {
  pending?: number;
  warned?: number;
  picked?: number;
  solved?: number;
  blocked?: number;
  all?: number;
}

export interface UserChatCounterDeltasDto {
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

export interface UserEventCountersDto {
  all?: number;
  active?: number;
  pending?: number;
  invitations?: number;
  hosting?: number;
  drafts?: number;
  watchlist?: number;
  trash?: number;
}

export interface UserEventCounterDeltasDto {
  all?: number;
  active?: number;
  pending?: number;
  invitations?: number;
  hosting?: number;
  drafts?: number;
  watchlist?: number;
  trash?: number;
}

export interface UserAssetCountersDto {
  cars?: number;
  accommodation?: number;
  supplies?: number;
  tickets?: number;
  carsPending?: number;
  accommodationPending?: number;
  suppliesPending?: number;
}

export interface UserAssetCounterDeltasDto {
  cars?: number;
  accommodation?: number;
  supplies?: number;
  tickets?: number;
  carsPending?: number;
  accommodationPending?: number;
  suppliesPending?: number;
}

export interface UserFeedbackCountersDto {
  ownEvents?: number;
  pending?: number;
  feedbacked?: number;
  removed?: number;
}

export interface UserFeedbackCounterDeltasDto {
  ownEvents?: number;
  pending?: number;
  feedbacked?: number;
  removed?: number;
}

export interface UserRealtimeCountersDto extends UserMenuCountersDto {
  impressionsHostChanged?: boolean;
  impressionsMemberChanged?: boolean;
}

export interface UserPaymentTotalsDto {
  outgoing: Record<string, number>;
  incoming: Record<string, number>;
  all: Record<string, number>;
}

export interface UserNotificationDeviceDto {
  deviceId: string;
  notificationsEnabled: boolean;
}

export interface UserRealtimeLongPollResponseDto {
  accountCounters?: UserMenuCountersDto | null;
  contentModeration?: import('../content/content-moderation.interface').ContentModerationSnapshot | null;
  following?: import('./following.interface').FollowingState;
  feedCounters?: import('../content/photo-feed.interface').PhotoFeedCounters;
  paymentCardsAvailable?: boolean;
  paymentCurrencies?: readonly string[];
  /** Current display-only EUR per currency unit, refreshed by profile polling. */
  paymentExchangeRates?: Readonly<Record<string, number>>;
  paymentSummaryCurrency?: string;
  userId: string;
  profileStatus?: UserDto['profileStatus'] | null;
  locationCoordinates?: LocationCoordinates | null;
  notificationDevices?: UserNotificationDeviceDto[];
  counters: UserRealtimeCountersDto;
  impressions: UserImpressionsDto;
  offlineTicketSnapshot?: AssetContracts.AssetTicketPageResultDTO | null;
  paymentTotals?: UserPaymentTotalsDto | null;
  cursor?: string | null;
  serverTsIso?: string;
}

export interface UserLocationEligibilityResponseDto {
  eligible: boolean;
  partitionKey?: string | null;
  message?: string | null;
  securityGateEnabled?: boolean;
  locationRequired?: boolean;
}

export interface UserSelectorListItemDto {
  baseGroupTypes?: import('../groups/group-type').GroupType[];
  id: string;
  locationCoordinates?: LocationCoordinates | null;
  locationRequired?: boolean;
  name: string;
  city: string;
  initials: string;
  avatarUrl?: string;
  gender: AppConstants.UserGender;
  statusText?: string;
  completion?: number;
  profileFormVersion?: number;
  status?: string;
  deletedAtIso?: string | null;
}

export type UserSelectorRole = 'member' | 'operator' | 'admin';

export type InterfaceMode = 'lite' | 'advanced';

export class UserDto {
  interfaceMode?: InterfaceMode;
  id = '';
  name = '';
  age = 0;
  birthday = '';
  city = '';
  height = '';
  physique = '';
  languages: string[] = [];
  horoscope = '';
  initials = '';
  gender: AppConstants.UserGender = 'man';
  statusText = '';
  hostTier = '';
  traitLabel = '';
  completion = 0;
  profileFormVersion?: number;
  headline = '';
  about = '';
  affinity?: number;
  locationCoordinates?: LocationCoordinates;
  partitionKey?: string;
  images?: string[];
  profileDetails?: ProfileContracts.ProfileDetailFormGroup[];
  impressions?: UserImpressionsDto;
  profileStatus: AppConstants.ProfileStatus = 'public';
  previousProfileStatus?: AppConstants.ProfileStatus | null;
  deletedAtIso?: string | null;
  admin?: boolean;
  operator?: boolean;
  notificationPreferences?: UserNotificationPreferencesDto;
  notificationDevices?: UserNotificationDeviceDto[];
  paymentTotals?: UserPaymentTotalsDto;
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
    menuCounters?: Record<string, number>;
    paymentRefundsPending?: number;
    contactRequestsPending?: number;
    chat?: UserChatCountersDto;
    event?: UserEventCountersDto;
    asset?: UserAssetCountersDto;
    feedbackCounts?: UserFeedbackCountersDto;
    adminJobs?: number;
    adminMetrics?: number;
  } = {
    game: 0,
    chats: 0,
    invitations: 0,
    events: 0,
    hosting: 0
  };

  constructor() {
    this.images = [];
    this.profileDetails = [];
  }
}

export interface UserByIdQueryResponse {
  user: UserDto | null;
  filterCount?: number;
  filterPreferences?: ActivityContracts.UserGameFilterPreferencesDto | null;
  counterOverrides?: UserMenuCountersDto | null;
}

export class ProfileExtDto {
  affiliateCode?: string;
  profile = new UserDto();
  experienceEntries: ProfileContracts.ExperienceEntry[] = [];
}

export interface ProfileExtByIdQueryResponse {
  workspace?: import('../groups/community-group.interface').GroupWorkspace | null;
  accountProfile?: UserDto | null;
  profileExt: ProfileExtDto | null;
  filterCount?: number;
  filterPreferences?: ActivityContracts.UserGameFilterPreferencesDto | null;
  counterOverrides?: UserMenuCountersDto | null;
}

export interface UserFeedbackSubmitRequestDto {
  userId?: string;
  category: string;
  subject: string;
  details: string;
}

export interface UserReportUserSubmitRequestDto {
  userId?: string;
  handle: string;
  reason: string;
  details: string;
  targetUserId?: string;
  memberEntryId?: string | null;
  eventId?: string;
  eventTitle?: string | null;
  eventStartAtIso?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  sourceText?: string | null;
  chatId?: string | null;
  messageId?: string | null;
  assetId?: string | null;
  assetType?: string | null;
}

export interface UserLogoutRequestDto {
  userId: string;
}

export interface UserDeleteRequestDto {
  userId: string;
}

export interface UserSubmitActionResponseDto {
  submitted: boolean;
  message?: string | null;
}

export interface UserService {
  queryAvailableDemoUsers(selectorRole?: UserSelectorRole): Promise<UserSelectorListItemDto[]>;
  checkLocationEligibility(coordinates?: LocationCoordinates | null): Promise<UserLocationEligibilityResponseDto>;
  queryUserById(userId?: string, requestTimeoutMs?: number): Promise<UserByIdQueryResponse>;
  loadProfileExtById(userId?: string, requestTimeoutMs?: number, groupId?: string | null, location?: LocationCoordinates): Promise<ProfileExtByIdQueryResponse>;
  queryUserRealtimeLongPoll(userId: string, cursor?: string | null, requestTimeoutMs?: number): Promise<UserRealtimeLongPollResponseDto | null>;
  saveUserFilterPreferences(userId: string, preferences: ActivityContracts.UserGameFilterPreferencesDto): Promise<void>;
  saveInterfaceMode(id: string, interfaceMode: InterfaceMode): Promise<void>;
  saveUserProfile(user: UserDto, requestTimeoutMs?: number): Promise<UserDto | null>;
  saveUserProfileExt(request: ProfileExtDto, requestTimeoutMs?: number): Promise<UserDto | null>;
  submitUserFeedback(request: UserFeedbackSubmitRequestDto, signal?: AbortSignal, requestTimeoutMs?: number): Promise<UserSubmitActionResponseDto>;
  submitReportUser(request: UserReportUserSubmitRequestDto, signal?: AbortSignal, requestTimeoutMs?: number): Promise<UserSubmitActionResponseDto>;
  logoutUser(request: UserLogoutRequestDto, signal?: AbortSignal, requestTimeoutMs?: number): Promise<UserSubmitActionResponseDto>;
  deleteUser(request: UserDeleteRequestDto, signal?: AbortSignal, requestTimeoutMs?: number): Promise<UserSubmitActionResponseDto>;
}
