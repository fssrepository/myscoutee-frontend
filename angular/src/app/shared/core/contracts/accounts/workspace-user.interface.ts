import { AccountProfile } from '@fssrepository/myscoutee-base/app/shared/core/contracts/accounts/user.interface';
import type * as Shared from '@fssrepository/myscoutee-base/app/shared/core/contracts/accounts/user.interface';
import type * as ActivityContracts from '../common/activity.interface';
import type * as AssetContracts from '../assets/asset.interface';
import type * as ProfileContracts from './profile.interface';

export * from '@fssrepository/myscoutee-base/app/shared/core/contracts/accounts/user.interface';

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
  score?: number;
  host?: UserImpressionsSectionDto;
  member?: UserImpressionsSectionDto;
}

export interface UserMenuCountersDto extends Shared.UserMenuCountersDto {
  game?: number;
  invitations?: number;
  events?: number;
  hosting?: number;
  cars?: number;
  accommodation?: number;
  supplies?: number;
  tickets?: number;
  contacts?: number;
  feedback?: number;
  menuCounters?: Record<string, number>;
  paymentRefundsPending?: number;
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

export interface UserChatCountersDto extends Shared.UserChatCountersDto {
  event?: number;
  subEvent?: number;
  group?: number;
  service?: number;
  campaign?: number;
  cases?: number;
  groupSupport?: number;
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
  all?: number;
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

export interface UserRealtimeLongPollResponseDto extends Omit<Shared.UserRealtimeLongPollResponseDto, 'cursor' | 'serverTsIso'> {
  accountCounters?: UserMenuCountersDto | null;
  contentModeration?: import('../content/content-moderation.interface').ContentModerationSnapshot | null;
  following?: import('./following.interface').FollowingState;
  feedCounters?: import('../content/photo-feed.interface').PhotoFeedCounters;
  paymentCardsAvailable?: boolean;
  paymentCurrencies?: readonly string[];
  /** Current display-only EUR per currency unit, refreshed by profile polling. */
  paymentExchangeRates?: Readonly<Record<string, number>>;
  paymentSummaryCurrency?: string;
  counters: UserRealtimeCountersDto;
  impressions: UserImpressionsDto;
  offlineTicketSnapshot?: AssetContracts.AssetTicketPageResultDTO | null;
  paymentTotals?: UserPaymentTotalsDto | null;
  cursor?: string | null;
  serverTsIso?: string;
}

export interface UserSelectorListItemDto extends Shared.UserSelectorListItemDto {
  baseGroupTypes?: import('../groups/group-type').GroupType[];
  statusText?: string;
  completion?: number;
}

export interface UserGameSettings {
  enabled: boolean;
  newContacts: boolean;
  met: boolean;
  excludeAfterSecondMeeting: boolean;
}

export const DEFAULT_GAME_SETTINGS: Readonly<UserGameSettings> = { enabled: true, newContacts: true, met: false, excludeAfterSecondMeeting: false };

export class UserDto extends AccountProfile {
  gameSettings?: UserGameSettings;
  age = 0;
  birthday = '';
  height = '';
  physique = '';
  languages: string[] = [];
  horoscope = '';
  statusText = '';
  hostTier = '';
  traitLabel = '';
  affinity?: number;
  profileDetails?: ProfileContracts.ProfileDetailFormGroup[];
  impressions?: UserImpressionsDto;
  paymentTotals?: UserPaymentTotalsDto;
  activities: UserMenuCountersDto & {
    game: number;
    chats: number;
    invitations: number;
    events: number;
    hosting: number;
  } = {
    game: 0,
    chats: 0,
    invitations: 0,
    events: 0,
    hosting: 0
  };

  constructor() {
    super();
    this.images = [];
    this.profileDetails = [];
  }
}

export interface UserByIdQueryResponse extends Shared.UserByIdQueryResponse<UserDto, UserMenuCountersDto> {
  filterCount?: number;
  gameSettings?: UserGameSettings;
  filterPreferences?: ActivityContracts.UserGameFilterPreferencesDto | null;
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
  gameSettings?: UserGameSettings;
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

export interface UserService extends Shared.UserService<UserDto, UserByIdQueryResponse, UserSelectorListItemDto> {
  loadProfileExtById(userId?: string, requestTimeoutMs?: number, groupId?: string | null, location?: Shared.LocationCoordinates): Promise<ProfileExtByIdQueryResponse>;
  queryUserRealtimeLongPoll(userId: string, cursor?: string | null, requestTimeoutMs?: number): Promise<UserRealtimeLongPollResponseDto | null>;
  saveUserFilterPreferences(userId: string, preferences: ActivityContracts.UserGameFilterPreferencesDto): Promise<void>;
  saveGameSettings(id: string, settings: UserGameSettings): Promise<void>;
  saveInterfaceMode(id: string, interfaceMode: Shared.InterfaceMode): Promise<void>;
  saveUserProfileExt(request: ProfileExtDto, requestTimeoutMs?: number): Promise<UserDto | null>;
  submitUserFeedback(request: UserFeedbackSubmitRequestDto, signal?: AbortSignal, requestTimeoutMs?: number): Promise<Shared.UserSubmitActionResponseDto>;
  submitReportUser(request: UserReportUserSubmitRequestDto, signal?: AbortSignal, requestTimeoutMs?: number): Promise<Shared.UserSubmitActionResponseDto>;
}
