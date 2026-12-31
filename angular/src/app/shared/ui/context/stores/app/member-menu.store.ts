import {
  Injectable,
  signal
} from '@angular/core';

import type {
  ActivityMemberOwnerType,
  AssetFilterType,
  AssetType,
  SubEventResourceFilter
} from '../../../../core/common/workspace-constants';
import type { ActivityMemberDTO } from '../../../../core/contracts/common/activity.interface';
import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type { AssetDTO, AssetMemberStatusChangeDTO } from '../../../../core/contracts';
import type { EventEditorTarget, SubEventDTO } from '../../../../core/contracts/events/event.interface';
import type { PopupHeaderLookup } from '../../../converters/chat/popup-header.model';
import type {
  ResourceAssetDTO,
  SubEventResourcePopupPresentationHeader
} from '../event/sub-event-resource-popup.store';

export type ActivityMembersChangedHandler = (
  members: readonly ActivityMemberDTO[],
  statusChange: AssetMemberStatusChangeDTO | undefined,
  totals: { acceptedMembers: number; pendingMembers: number },
  acceptedViewerId?: string
) => void;

export interface NavigatorActivitiesRequest {
  updatedMs: number;
  primaryFilter: 'rates' | 'chats' | 'events';
  eventScope?: 'all' | 'active-events' | 'pending' | 'invitations' | 'my-events' | 'drafts' | 'watchlist' | 'trash';
  adminServiceOnly?: boolean;
}

export interface NavigatorAssetRequest {
  updatedMs: number;
  assetFilter: AssetFilterType;
}

export interface NavigatorFeedbackRequest {
  updatedMs: number;
}

export type ActivitiesNavigationRequest =
  | { type: 'eventExplore'; stacked?: boolean; followedOnly?: boolean }
  | { type: 'eventCheckoutDraft'; sourceId: string }
  | {
      type: 'assetExplore';
      assetType?: AssetType;
      assetId?: string;
      viewOnly?: boolean;
      fallbackAsset?: AssetDTO;
      startAtIso?: string;
      endAtIso?: string;
    }
  | {
      type: 'chatResource';
      ownerId?: string;
      item: ChatDTO;
      resourceType: SubEventResourceFilter;
      subEvent: SubEventDTO;
      popupHeader?: SubEventResourcePopupPresentationHeader | null;
      group?: {
        id: string;
        groupLabel: string;
        accepted?: number;
        pending?: number;
        capacityMax?: number;
        canManage?: boolean;
      } | null;
      assetAssignmentIds?: Partial<Record<AssetType, string[]>>;
      assetCardsByType?: Partial<Record<AssetType, ResourceAssetDTO[]>>;
      openExplore?: boolean;
      assetViewId?: string;
    }
  | {
      type: 'members';
      /** Authorized snapshot supplied by the caller; no owner lookup, polling or membership edits. */
      snapshotOnly?: boolean;
      followedOrganizers?: boolean;
      mingleLive?: boolean;
      ownerId: string;
      parentZIndex?: number;
      ownerUserId?: string;
      communityUnderReview?: boolean;
      ownerType?: ActivityMemberOwnerType;
      parentOwnerId?: string;
      parentOwnerType?: ActivityMemberOwnerType;
      eventId?: string;
      subEventId?: string;
      assetRequestId?: string;
      resourceType?: AssetType;
      assetOwnerUserId?: string;
      scopedBorrowAsset?: boolean;
      canTakeOverAsset?: boolean;
      subtitle?: string;
      canManage?: boolean;
      viewOnly?: boolean;
      acceptedMembers?: number;
      pendingMembers?: number;
      capacityMin?: number;
      capacityTotal?: number;
      members?: readonly ActivityMemberDTO[];
      metricIdentity?: string;
      lookup?: PopupHeaderLookup;
      onMembersChanged?: ActivityMembersChangedHandler;
      onTakeOverAsset?: () => void;
      onInvite?: () => void;
    }
  | { type: 'eventEditorMembers'; ownerId: string; title?: string; canManage?: boolean }
  | { type: 'eventEditorCreate'; target: EventEditorTarget }
  | { type: 'eventEditor'; eventId: string; target: EventEditorTarget; readOnly: boolean };

@Injectable({
  providedIn: 'root'
})
export class MemberMenuStore {
  private readonly navigatorActivitiesRequestRef = signal<NavigatorActivitiesRequest | null>(null);
  private readonly navigatorAssetRequestRef = signal<NavigatorAssetRequest | null>(null);
  private readonly navigatorFeedbackRequestRef = signal<NavigatorFeedbackRequest | null>(null);
  private readonly activitiesNavigationRequestRef = signal<ActivitiesNavigationRequest | null>(null);
  private readonly chatMembersSyncRef = signal<{
    chatId: string;
    userId: string;
    members: readonly ActivityMemberDTO[];
  } | null>(null);

  readonly navigatorActivitiesRequest = this.navigatorActivitiesRequestRef.asReadonly();
  readonly navigatorAssetRequest = this.navigatorAssetRequestRef.asReadonly();
  readonly navigatorFeedbackRequest = this.navigatorFeedbackRequestRef.asReadonly();
  readonly activitiesNavigationRequest = this.activitiesNavigationRequestRef.asReadonly();
  readonly chatMembersSync = this.chatMembersSyncRef.asReadonly();

  syncChatMembers(chatId: string, userId: string, members: readonly ActivityMemberDTO[]): void {
    this.chatMembersSyncRef.set({ chatId, userId, members });
  }

  openNavigatorActivitiesRequest(
    primaryFilter: 'rates' | 'chats' | 'events',
    eventScope?: 'all' | 'active-events' | 'pending' | 'invitations' | 'my-events' | 'drafts' | 'watchlist' | 'trash',
    options: { adminServiceOnly?: boolean } = {}
  ): void {
    this.navigatorActivitiesRequestRef.set({
      updatedMs: Date.now(),
      primaryFilter,
      eventScope,
      adminServiceOnly: options.adminServiceOnly === true
    });
  }

  clearNavigatorActivitiesRequest(): void {
    this.navigatorActivitiesRequestRef.set(null);
  }

  openNavigatorAssetRequest(assetFilter: AssetFilterType): void {
    this.navigatorAssetRequestRef.set({
      updatedMs: Date.now(),
      assetFilter
    });
  }

  clearNavigatorAssetRequest(): void {
    this.navigatorAssetRequestRef.set(null);
  }

  openNavigatorFeedbackRequest(): void {
    this.navigatorFeedbackRequestRef.set({
      updatedMs: Date.now()
    });
  }

  clearNavigatorFeedbackRequest(): void {
    this.navigatorFeedbackRequestRef.set(null);
  }

  requestActivitiesNavigation(request: ActivitiesNavigationRequest): void {
    this.activitiesNavigationRequestRef.set(request);
  }

  clearActivitiesNavigationRequest(): void {
    this.activitiesNavigationRequestRef.set(null);
  }
}
