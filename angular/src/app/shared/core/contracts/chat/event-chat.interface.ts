import type { ChatChannelType } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type { AssetType } from '../../common/workspace-constants';
import type { SubEventDTO } from '../events/event.interface';

export function chatMemberOwnerType(channelType?: ChatChannelType | null) {
  switch (channelType) {
    case 'mainEvent': return 'event';
    case 'optionalSubEvent': return 'subEvent';
    case 'groupSubEvent': return 'group';
    default: return null;
  }
}

export interface ChatMetricBucketDTO {
  accepted: number;
  pending: number;
  capacityMin: number;
  capacityMax: number;
}

export interface ChatMetricsDTO {
  members?: ChatMetricBucketDTO | null;
  transport?: ChatMetricBucketDTO | null;
  accommodation?: ChatMetricBucketDTO | null;
  supplies?: ChatMetricBucketDTO | null;
  groupsCount?: number | null;
  pendingTotal: number;
}

export interface ChatGroupContextDTO {
  id: string;
  name: string;
  source?: string | null;
  accepted: number;
  pending: number;
  capacityMin: number;
  capacityMax: number;
}

export interface ChatNavigationContextDTO {
  eventId: string;
  eventTitle: string;
  eventTarget: 'events' | 'hosting';
  eventPendingMembers: number;
  subEvent: SubEventDTO;
  group?: ChatGroupContextDTO | null;
}

export interface ChatServiceEnsureInput {
  serviceContext: 'event' | 'asset' | 'campaign' | 'case' | 'groupSupport';
  eventId?: string;
  campaignId?: string;
  caseId?: string;
  caseOfferId?: string;
  announcementId?: string;
  subEventId?: string | null;
  assetId?: string | null;
  targetUserId: string;
  title: string;
  lastMessage: string;
  avatarSource?: string | null;
}

declare module '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface' {
  interface ChatMessageAttachment {
    assetType?: AssetType | null;
  }

  interface ChatDTO {
    canLeave?: boolean;
    metrics?: ChatMetricsDTO | null;
    navigationContext?: ChatNavigationContextDTO | null;
  }
}

declare module '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity' {
  interface ChatMessageAttachmentRecord {
    assetType?: AssetType | null;
  }
}
