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

export function cloneChatMetrics(metrics: ChatMetricsDTO): Required<ChatMetricsDTO>;
export function cloneChatMetrics(metrics: ChatMetricsDTO | null | undefined): Required<ChatMetricsDTO> | null | undefined;
export function cloneChatMetrics(metrics: ChatMetricsDTO | null | undefined) {
  return metrics && {
    members: metrics.members ? { ...metrics.members } : null,
    transport: metrics.transport ? { ...metrics.transport } : null,
    accommodation: metrics.accommodation ? { ...metrics.accommodation } : null,
    supplies: metrics.supplies ? { ...metrics.supplies } : null,
    groupsCount: metrics.groupsCount ?? null,
    pendingTotal: Math.max(0, Math.trunc(Number(metrics.pendingTotal) || 0))
  };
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
