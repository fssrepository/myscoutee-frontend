import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { input, ErrorHandler, ChangeDetectionStrategy } from '@angular/core';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import {
  UiDateUtils,
  type CardMenuActionEvent,
  type InfoCardData,
  PopupComponent,
  type PopupModel,
  DialogStore
} from '@fssrepository/myscoutee-components';

import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import {
  CommonModule
} from '@angular/common';
import {
  Component,
  DestroyRef,
  HostListener,
  computed,
  effect,
  inject,
  untracked
} from '@angular/core';
import {
  FormsModule
} from '@angular/forms';
import {
  ActivityResourceBuilder
} from '../../../shared/core/base/builders/events/activity-resource.builder';
import {
  AssetCardBuilder
} from '../../../shared/core/base/builders/assets/asset-card.builder';
import {
  AssetDefaultsBuilder
} from '../../../shared/core/base/builders/assets/asset-defaults.builder';
import {
  PricingBuilder
} from '../../../shared/core/base/builders/payments/pricing.builder';
import {
  ActivityResourcesService
} from '../../../shared/core/base/services/events/activity-resources.service';
import {
  EventChatsService
} from '../../../shared/core/base/services/chat/event-chats.service';
import {
  AssetsService as SharedAssetsService
} from '../../../shared/core/base/services/assets/assets.service';
import {
  EventsService
} from '../../../shared/core/base/services/events/events.service';
import {
  WorkspaceDeploymentConfigurationService
} from '../../../shared/core/base/services/platform/workspace-deployment-configuration.service';

import {
  PaymentAuthorizationService
} from '../../../shared/core/base/services/payments/payment-authorization.service';
import { WorkspaceUsersService } from '../../../shared/core/base/services/accounts/workspace-users.service';
import {
  I18nService
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type * as ContractTypes from '../../../shared/core/contracts';
import type * as ActivityContracts from '../../../shared/core/contracts/common/activity.interface';
import type { UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import {
  ActivityUtils
} from '../../../shared/core/base/activity-utils';
import {
  APP_STATIC_DATA
} from '../../../shared/core/common/app-static-data';

import {
  WorkspaceChatRowConverter,
  ActivitySubEventResourceInfoCardConverter,
  ChatPopupHeaderContextConverter,
  type ActivitySubEventResourceInfoCardConverterOptions
} from '../../../shared/ui/converters';
import {
  type ActivitiesNavigationRequest
} from '../../../shared/ui/context/stores/app/member-menu.store';
import {
  AssetStore,
  type AssetEditorCheckoutState,
  type AssetEditorRuntimeAssignmentState,
  type AssetEditorRuntimeRouteState
} from '../../../shared/ui/context/stores/asset/asset.store';
import {
  AssetPopupStore
} from '../../../shared/ui/context/stores/asset/asset-popup.store';
import {
  WorkspaceProfileStore
} from '../../../shared/ui/context/stores/profile/workspace-profile.store';

import {
  ActivitiesPopupStore,
  eventChatHeaderStateFromChat,
  eventChatPopupRequestFromChat
} from '../../../shared/ui/context/stores/activity/activities-popup.store';
import {
  ActivityStore,
  type ActivityMembersSyncState
} from '../../../shared/ui/context/stores/activity/activity.store';
import {
  SubEventResourcePopupStore,
  type SubEventResourceAssignmentQuantityUpdate
} from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import type {
  AssignedAssetJoinDialogState,
  AssignedAssetJoinPricingPreview,
  EventResourcePopupOutletActionRequest,
  ResourceAssetDTO,
  ResourceAssetViewState,
  ResourcePopupContext,
  SubEventResourcePopupPresentationHeader,
  SubEventResourcePopupRequest
} from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import {
  EventResourceListComponent,
  type EventResourceListModel
} from './resource-list/event-resource-list.component';

import type * as AppDTOs from '../../../shared/core/contracts';
import * as AppConstants from '../../../shared/core/common/workspace-constants';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';

@Component({
  selector: 'app-event-resource-popup',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    PopupComponent,
    EventResourceListComponent
  ],
  templateUrl: './event-resource-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./event-resource-popup.component.scss']
})
export class EventResourcePopupComponent {

  private showExplorePopup(context: ResourcePopupContext): void {
    const type = this.resourcePopupStore.resourceFilterRef();
    const { startAtIso, endAtIso } = ActivityResourceBuilder.defaultAssetExploreRange(context.subEvent);
    this.closeAssignedAssetJoinDialog();
    this.resourcePopupStore.assetExploreBorrowDialogRef.set(null);
    this.resourcePopupStore.assetExplorePopupRef.set({
      subEventId: context.subEvent.id,
      type,
      category: type === AppConstants.ASSET_TYPE_TRANSPORT ? '' : AssetDefaultsBuilder.defaultCategory(type),
      startAtIso,
      endAtIso,
      loading: true,
      error: null,
      cards: []
    });
  }

  private isCurrentResourceView(version: number, viewerId: string): boolean {
    return version === this.subEventResourceOpenVersion && viewerId === this.activeUser().id.trim();
  }

  private async loadReadonlyAssetEditor(
    generation: number,
    cardId: string,
    lookupUserId: string,
    onLoaded?: (detail: AppDTOs.AssetDetailDTO) => void
  ): Promise<void> {
    void this.assetPopupStore.ensureAssetPopupLoaded();
    if (!lookupUserId) {
      this.assetStore.setAssetEditorLoading(false);
      return;
    }
    const version = this.subEventResourceOpenVersion;
    const viewer = this.activeUser().id.trim();
    let loaded: AppDTOs.AssetDetailDTO | null;
    try {
      loaded = await this.assetsService.loadOwnedAssetDetailById(lookupUserId, cardId);
    } catch {
      // The editor can still show the original card while offline.
      loaded = null;
    }
    if (!this.assetStore.isCurrentAssetEditorLoad(generation, cardId)) return;
    if (loaded?.id === cardId && this.isCurrentResourceView(version, viewer)) {
      this.assetStore.applyAssetEditorForm(
        cardId, AssetCardBuilder.visibilityFromCard(loaded), AssetCardBuilder.buildAssetFormFromCard(loaded)
      );
      onLoaded?.(loaded);
    }
    this.assetStore.setAssetEditorLoading(false);
  }

  private readonly actionErrors = inject(ErrorHandler);
  protected readonly resourcePopupStore = inject(SubEventResourcePopupStore);
  protected readonly activitiesStore = inject(ActivitiesPopupStore);

  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly memberMenuStore = inject(MemberMenuStore);
  private readonly assetPopupStore = inject(AssetPopupStore);
  private readonly assetStore = inject(AssetStore);
  private readonly assetsService = inject(SharedAssetsService);
  private readonly eventsService = inject(EventsService);
  private readonly deploymentConfiguration = inject(WorkspaceDeploymentConfigurationService);
  private readonly paymentAuthorization = inject(PaymentAuthorizationService);
  private readonly usersService = inject(WorkspaceUsersService);
  private readonly profileStore = inject(WorkspaceProfileStore);
  private readonly dialogStore = inject(DialogStore);
  private readonly externalInvites = inject(ActivityInvitePopupStore);
  private readonly activityResourcesService = inject(ActivityResourcesService);
  private readonly chatsService = inject(EventChatsService);
  private readonly activityStore = inject(ActivityStore);
  private readonly i18n = inject(I18nService);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private readonly destroyRef = inject(DestroyRef);
  private unregisterExplanationContext: (() => void) | null = null;

  readonly parentZIndex = input(2500);

  private readonly requestUsers = computed(() =>
    ActivityUtils.indexAssetRequestUsers(this.usersService.peekCachedUsers())
  );

  private ownedAssetCards(): ResourceAssetDTO[] {
    return this.assetStore.assetCards();
  }

  private lastResourcePopupOutletActionRequestId = 0;
  private ownedAssetsHydration?: { owner: string; result: Promise<boolean> };
  private subEventResourceOpenVersion = 0;
  private destroyed = false;

  protected readonly resourceAssetViewOutletInputs = computed(() => ({
    view: this.resourceAssetView(),
    parentZIndex: this.resourcePopupZIndex()
  }));
  protected readonly membersPopupOutletInputs = computed(() => ({
    parentZIndex: this.resourcePopupZIndex()
  }));

  protected readonly resourcePopupZIndex = computed<number>(() => {
    return this.parentZIndex() + 100;
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.subEventResourceOpenVersion += 1;
      this.unregisterExplanationContext?.();
      this.unregisterExplanationContext = null;
    });

    effect(() => {
      const context = this.resourcePopupStore.popupContextRef();
      if (context) {
        this.unregisterExplanationContext ??= this.explanationGuide.registerContext('event.resources');
      } else {
        this.unregisterExplanationContext?.();
        this.unregisterExplanationContext = null;
      }
    });

    effect(() => {
      const deletedAssetEvent = this.assetStore.deletedAssetEvent();
      if (!deletedAssetEvent) {
        return;
      }
      untracked(() => {
        this.resourcePopupStore.removeDeletedAsset(deletedAssetEvent.cardId);
        this.syncPopupSubEventMetrics();
      });
    });

    effect(() => {
      const request = this.memberMenuStore.activitiesNavigationRequest();
      if (!request || (request.type !== 'chatResource' && request.type !== 'assetExplore')) {
        return;
      }
      this.memberMenuStore.clearActivitiesNavigationRequest();
      this.subEventResourceOpenVersion += 1;
      if (request.type === 'assetExplore') {
        this.openStandaloneAssetExploreRequest(request);
        return;
      }
      this.openFromChatRequest(request);
    });

    effect(() => {
      const request = this.memberMenuStore.activitiesNavigationRequest();
      if (!request || (request.type !== 'members' && request.type !== 'eventEditorMembers')) {
        return;
      }
      void this.activitiesStore.ensureEventMembersPopupLoaded();
    });

    effect(() => {
      const request = this.resourcePopupStore.subEventResourcePopupRequest();
      if (!request) {
        return;
      }
      const version = ++this.subEventResourceOpenVersion;
      untracked(() => void this.consumeSubEventResourceRequest(request, version));
    });

    effect(() => {
      if (this.resourceAssetView()) {
        void this.resourcePopupStore.ensureEventResourceAssetViewLoaded();
      }
    });

    effect(() => {
      const request = this.resourcePopupStore.eventResourcePopupOutletActionRequest();
      if (!request || request.requestId <= this.lastResourcePopupOutletActionRequestId) {
        return;
      }
      this.lastResourcePopupOutletActionRequestId = request.requestId;
      untracked(() => this.handleResourcePopupOutletActionRequest(request));
    });
  }

  private handleResourcePopupOutletActionRequest(request: EventResourcePopupOutletActionRequest): void {
    switch (request.kind) {
      case 'assetViewClose':
        this.closeResourceAssetView(request.event);
        return;
      case 'assetViewMembers':
        this.openAssetViewMembers(request.view, request.event);
        return;
      case 'assignedAssetJoinClose':
        this.closeAssignedAssetJoinDialog(request.event);
        return;
      case 'assignedAssetJoinPolicyToggle':
        this.toggleAssignedAssetJoinPolicy(request.policyId);
        return;
      case 'assignedAssetJoinConfirm':
        void this.confirmAssignedAssetJoin(request.event).catch(error => this.actionErrors.handleError(error));
        return;
    }
  }

  protected readonly resourcePopupModel = computed<PopupModel>(() => {
    const showHeader = !this.resourcePopupStore.resourceAssetViewReturnToChatRef()
      && !this.resourcePopupStore.assetExploreOnlyRef();
    return {
      title: this.popupTitle(),
      subtitle: this.popupSubtitle(),
      secondarySubtitle: this.popupSummary(),
      size: 'wide',
      height: 'full',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      showHeader,
      closeAriaLabel: 'event.resources.close.aria',
      onClose: () => this.closeResourcePopup()
    };
  });

  protected readonly resourceListModel = computed<EventResourceListModel>(() => {
    const context = this.resourcePopupStore.popupContextRef();
    return {
      filter: this.resourcePopupStore.resourceFilterRef(),
      metricIdentity: context ? this.chatMetricIdentity(context) : '',
      filterCounts: this.resourceFilterCounts(),
      canAssign: context?.viewOnly !== true,
      items: this.resourceCards(),
      rowView: this.resourceRowView
    };
  });

  private readonly resourceCardOptions = computed(() => this.resourceInfoCardConverterOptions({}));

  private readonly resourceRowView: EventResourceListModel['rowView'] = card => {
    const id = card.sourceAssetId ?? '';
    const membership = computed(() => this.assignedAssetMembersSync(id));
    return computed(() => {
      const sync = membership();
      const display = sync && !card.sourceRequestId ? {
        ...card,
        accepted: sync.acceptedMembers,
        pending: card.type === AppConstants.ASSET_TYPE_SUPPLIES ? card.pending : sync.pendingMembers
      } : card;
      const infoCard = ActivitySubEventResourceInfoCardConverter.convert(display, {
        ...this.resourceCardOptions(),
        memberSyncByOwnerId: sync ? { [id]: sync } : undefined
      });
      return { card: display, infoCard };
    });
  };

  private chatMetricIdentity(context: ResourcePopupContext): string {
    return this.scopeMetricIdentity(ActivityResourceBuilder.runtimeResourceScopeIdentity({
      ownerId: context.ownerId,
      subEventId: context.subEvent.id,
      groupId: context.groupId,
      runtimeKind: context.subEvent.runtimeKind,
      eventId: context.subEvent.eventId
    }));
  }

  private scopeMetricIdentity(scope: ReturnType<typeof ActivityResourceBuilder.runtimeResourceScopeIdentity>): string {
    if (!scope.chatChannelType || !scope.chatOwnerId) {
      return '';
    }
    return WorkspaceChatRowConverter.smartListKeyForIdentity(
      scope.chatChannelType,
      scope.chatOwnerId,
      scope.chatOwnerId
    );
  }

  private memberOwnerIdFromParts(
    ownerIdValue: string | null | undefined,
    subEventIdValue: string | null | undefined,
    groupIdValue?: string | null
  ): string {
    const scope = ActivityResourceBuilder.runtimeResourceScopeIdentity({
      ownerId: ownerIdValue, subEventId: subEventIdValue, groupId: groupIdValue
    });
    return scope.chatOwnerId || groupIdValue?.trim() || scope.resourceScopeId || scope.resourceOwnerId;
  }

  private parentEventOwnerId(
    ownerIdValue: string | null | undefined,
    subEventIdValue: string | null | undefined,
    groupIdValue?: string | null
  ): string {
    const ownerId = `${ownerIdValue ?? ''}`.trim();
    const subEventId = `${subEventIdValue ?? ''}`.trim();
    const groupId = `${groupIdValue ?? ''}`.trim();
    const suffix = subEventId
      ? groupId ? `:${subEventId}:${groupId}` : `:${subEventId}`
      : '';
    return suffix && ownerId.endsWith(suffix)
      ? ownerId.slice(0, -suffix.length)
      : ownerId;
  }

  private resourceMemberParent(context: ResourcePopupContext): ActivityContracts.ActivityMemberOwnerRef {
    return ActivityResourceBuilder.runtimeResourceScopeIdentity({
      ownerId: context.ownerId,
      subEventId: context.subEvent.id,
      groupId: context.groupId,
      memberOwnerId: context.groupMemberOwnerId,
      memberOwnerType: context.groupMemberOwnerType,
      runtimeKind: context.subEvent.runtimeKind,
      eventId: context.subEvent.eventId
    }).memberOwner ?? {
      ownerId: this.memberOwnerIdFromParts(context.ownerId, context.subEvent.id),
      ownerType: 'subEvent'
    };
  }

  private resourceInfoCardConverterOptions(
    memberSyncByOwnerId = this.activityStore.activityMembersSyncByOwnerId()
  ): ActivitySubEventResourceInfoCardConverterOptions {
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    const eventRecord = context
      ? this.eventsService.peekKnownRecordById(activeUserId, context.ownerId)
      : null;
    return {
      viewOnly: context?.viewOnly === true,
      context,
      activeUserId,
      assetsByIdentity: this.resourceSourceAssetCards(),
      assetSettingsByKey: this.resourcePopupStore.assignedAssetSettingsByKey,
      users: this.requestUsers,
      eventCreatorUserId: eventRecord?.creatorUserId ?? context?.assetOwnerUserId ?? null,
      memberSyncByOwnerId
    };
  }

  private readonly resourceSourceAssetCards = computed(() => {
    const context = this.resourcePopupStore.popupContextRef();
    const cardsByIdentity = new Map<string, ResourceAssetDTO>();
    const add = (card: ResourceAssetDTO): void => {
      cardsByIdentity.set(`${card.type}:${card.id.trim()}`, card);
    };
    this.ownedAssetCards().forEach(add);
    if (!context) {
      return cardsByIdentity;
    }
    for (const type of AppConstants.ASSET_TYPES) {
      (context.fallbackCardsByType[type] ?? []).forEach(add);
    }
    for (const state of this.visibleResourceStates(context)) {
      for (const type of AppConstants.ASSET_TYPES) {
        (state.fallbackAssetCardsByType?.[type] ?? []).forEach(add);
      }
    }
    return cardsByIdentity;
  });

  protected openAssetViewMembers(view: ResourceAssetViewState, event: Event): void {
    event.stopPropagation();
    void this.openAssetMembersPopup(view.card, event).catch(error => this.actionErrors.handleError(error));
  }

  protected onResourceCardMenuAction(card: AppDTOs.SubEventResourceCardDTO, event: CardMenuActionEvent<InfoCardData>): void {
    if (event.actionId === 'viewAsset') {
      this.openResourceAssetView(card, 'view', new Event('click'));
      return;
    }
    if (this.resourcePopupStore.popupContextRef()?.viewOnly) {
      return;
    }
    if (event.actionId === 'editAsset') {
      this.openResourceAssetView(card, 'edit', new Event('click'));
      return;
    }
    if (event.actionId === 'joinResource') {
      this.join(card, new Event('click'));
      return;
    }
    if (event.actionId === 'leaveResource') {
      this.leave(card, new Event('click'));
      return;
    }
    if (event.actionId === 'route') {
      this.openResourceAssetView(card, 'edit', new Event('click'));
      return;
    }
    if (event.actionId === 'askOrganizer' || event.actionId === 'askAssetOwner') {
      void this.openResourceServiceChat(card, new Event('click'));
      return;
    }
    if (event.actionId === 'shareAsset') {
      this.openResourceShareDialog(card);
      return;
    }
    if (event.actionId === 'paymentSummary') {
      void this.openBorrowedAssetPaymentSummary(card, new Event('click'));
      return;
    }
    if (event.actionId === 'reportManager' || event.actionId === 'reportOrganizer') {
      this.reportResourceManager(card, new Event('click'));
      return;
    }
    if (event.actionId === 'removeAssignment' || event.actionId === 'delete') {
      this.requestDeleteResourceCard(card, new Event('click'));
    }
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscapePressed(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (keyboardEvent.defaultPrevented) {
      return;
    }
    if (this.resourcePopupStore.assignedAssetJoinDialogRef()) {
      keyboardEvent.preventDefault();
      keyboardEvent.stopPropagation();
      this.closeAssignedAssetJoinDialog();
      return;
    }
    if (this.resourceAssetView()) {
      keyboardEvent.preventDefault();
      keyboardEvent.stopPropagation();
      this.closeResourceAssetView();
      return;
    }
  }

  private openResourceShareDialog(card: AppDTOs.SubEventResourceCardDTO): void {
    void this.externalInvites.openExternalInvitePopup('asset', card.sourceAssetId?.trim() || card.id, card.title, this.activeUser().id, card.type as AppConstants.AssetType);
  }

  private async openResourceServiceChat(card: AppDTOs.SubEventResourceCardDTO, event: Event): Promise<void> {
    event.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    if (!context || !activeUserId) {
      return;
    }
    const version = this.subEventResourceOpenVersion;
    const eventId = ActivityResourceBuilder.runtimeResourceScopeIdentity({
      ownerId: context.ownerId,
      subEventId: context.subEvent.id,
      groupId: context.groupId,
      runtimeKind: context.subEvent.runtimeKind,
      eventId: context.subEvent.eventId
    }).eventId;
    const sourceCard = card.sourceAssetId && card.type !== 'Members'
      ? this.resolveSubEventAssignedAssetCard(context.subEvent.id, card.type as AppConstants.AssetType, card.sourceAssetId)
      : null;
    const target = this.resolveResourceReportTarget(card, sourceCard);
    const targetUserId = target?.userId.trim();
    if (!targetUserId || targetUserId === activeUserId) {
      return;
    }
    if (!sourceCard) {
      await this.usersService.warmCachedUsers([targetUserId]);
      if (!this.isCurrentResourceView(version, activeUserId)) return;
    }
    const activeUser = this.activeUser();
    const targetUser = sourceCard ? null : this.usersService.peekCachedUserById(targetUserId);
    const targetName = sourceCard?.ownerName?.trim() || target?.name?.trim() || 'Asset owner';
    const serviceContext = sourceCard ? 'asset' as const : 'event' as const;
    const sourceId = sourceCard?.id ?? eventId;
    const chat: ChatDTO = {
      id: sourceCard
        ? `c-service-asset-${sourceCard.id}-${context.subEvent.id}-${activeUserId}`
        : `c-service-event-${eventId}-${activeUserId}`,
      avatar: ActivityUtils.initialsFromText(targetName),
      title: sourceCard ? `Ask Asset Owner · ${card.title}` : `Contact Organizer · ${card.title}`,
      lastMessage: sourceCard
        ? `Service chat with the asset owner for ${card.title}.`
        : `Service chat with the organizer for ${context.parentTitle}.`,
      lastSenderId: targetUserId,
      memberIds: [activeUserId, targetUserId],
      members: ChatPopupHeaderContextConverter.memberSummaries([
        { id: activeUserId, user: activeUser },
        {
          id: targetUserId,
          user: targetUser,
          fallbackName: targetName,
          imageUrl: sourceCard?.ownerAvatarUrl
        }
      ]),
      unread: 0,
      dateIso: new Date().toISOString(),
      channelType: 'serviceEvent',
      serviceContext,
      assetId: sourceCard?.id,
      ownerId: sourceId,
      ownerUserId: activeUserId,
      eventId,
      subEventId: context.subEvent.id
    };
    await this.activitiesStore.ensureEventChatPopupLoaded();
    if (!this.isCurrentResourceView(version, activeUserId)) return;
    this.activitiesStore.openStackedEventChat(
      {
        ...eventChatPopupRequestFromChat(chat),
        parentZIndex: this.resourcePopupZIndex()
      },
      eventChatHeaderStateFromChat(chat)
    );
  }

  private reportResourceManager(card: AppDTOs.SubEventResourceCardDTO, event: Event): void {
    event.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    const target = this.resolveResourceReportTarget(card);
    if (!context || !target || target.userId === this.activeUser().id.trim()) {
      return;
    }
    this.profileStore.openReportUserPopup({
      targetUserId: target.userId,
      targetName: target.name,
      eventId: context.ownerId,
      eventTitle: target.ownerType === 'asset' ? card.title : context.parentTitle,
      eventStartAtIso: context.subEvent.startAt,
      eventTimeframe: this.reportContextTimeframe(context),
      ownerType: target.ownerType
    });
  }

  private resolveResourceReportTarget(card: AppDTOs.SubEventResourceCardDTO, source?: ResourceAssetDTO | null): {
    userId: string;
    name: string;
    ownerType: AppConstants.ActivityMemberOwnerType;
  } | null {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return null;
    }
    const sourceCard = source !== undefined ? source : card.sourceAssetId && card.type !== 'Members'
      ? this.resolveSubEventAssignedAssetCard(context.subEvent.id, card.type as AppConstants.AssetType, card.sourceAssetId)
      : null;
    const managerUserId = sourceCard?.ownerUserId?.trim() || (
      card.type === AppConstants.ASSET_TYPE_TRANSPORT || card.type === AppConstants.ASSET_TYPE_ACCOMMODATION
        ? this.assignedAssetManagerUserId(context.subEvent.id, card.type, card.sourceAssetId || '')
        : ''
    );
    if (managerUserId) {
      return {
        userId: managerUserId,
        name: sourceCard?.ownerName?.trim() || this.reportTargetName(managerUserId, 'Manager'),
        ownerType: 'asset'
      };
    }
    const eventRecord = this.eventsService.peekKnownRecordById(this.activeUser().id.trim(), context.ownerId);
    const organizerUserId = `${eventRecord?.creatorUserId ?? context.subEvent.createdByUserId ?? ''}`.trim();
    if (!organizerUserId) {
      return null;
    }
    return {
      userId: organizerUserId,
      name: eventRecord?.creatorName?.trim() || this.reportTargetName(organizerUserId, 'Organizer'),
      ownerType: 'event'
    };
  }

  private reportTargetName(userId: string, fallback: string): string {
    return this.userProfileStore.reportTargetName(userId, fallback, this.activeUser());
  }

  private reportContextTimeframe(context: ResourcePopupContext): string {
    return ActivityResourceBuilder.reportContextTimeframe(context);
  }

  private activeUser(): UserDto {
    const activeUserId = this.userProfileStore.activeUserId().trim();
    return this.userProfileStore.activeUserProfile()
      ?? this.usersService.peekCachedUserById(activeUserId)
      ?? this.createFallbackUser(activeUserId);
  }

  private openFromChatRequest(request: Extract<ActivitiesNavigationRequest, { type: 'chatResource' }>): void {
    if (request.resourceType === 'Members') {
      const ownerId = `${request.item.ownerId ?? ''}`.trim()
        || this.memberOwnerIdFromParts(request.ownerId, request.subEvent.id, request.group?.id);
      const ownerType = request.item.channelType === 'groupSubEvent' ? 'group' : 'subEvent';
      const parentOwnerId = this.parentEventOwnerId(ownerId, request.subEvent.id, request.group?.id);
      const bucket = request.item.metrics?.members ?? null;
      this.memberMenuStore.requestActivitiesNavigation({
        type: 'members',
        ownerId,
        ownerType,
        parentOwnerId,
        parentOwnerType: 'event',
        eventId: parentOwnerId,
        subEventId: request.subEvent.id,
        subtitle: `${request.group?.groupLabel ?? request.subEvent.name ?? request.item.title ?? ''}`.trim() || 'Members',
        canManage: request.group?.canManage === true,
        viewOnly: request.group?.id ? request.group.canManage !== true : undefined,
        acceptedMembers: Math.max(0, Math.trunc(Number(bucket?.accepted ?? request.group?.accepted ?? request.subEvent.membersAccepted) || 0)),
        pendingMembers: Math.max(0, Math.trunc(Number(bucket?.pending ?? request.group?.pending ?? request.subEvent.membersPending) || 0)),
        capacityTotal: Math.max(
          0,
          Math.trunc(Number(bucket?.capacityMax ?? request.group?.capacityMax ?? request.subEvent.capacityMax) || 0)
        ),
        metricIdentity: WorkspaceChatRowConverter.smartListKeyForIdentity(
          request.item.channelType ?? null,
          ownerId,
          request.item.id
        )
      });
      return;
    }

    const context = this.buildPopupContext(
      'chat',
      request.ownerId?.trim() || request.item.ownerId?.trim() || '',
      request.item.title,
      request.resourceType,
      request.subEvent,
      request.group ?? null,
      request.assetCardsByType,
      request.popupHeader ?? null
    );
    this.seedAssignmentsFromRequest(context.subEvent.id, request.assetAssignmentIds, context.fallbackCardsByType);
    this.openPopupContext(context, request.resourceType);
    this.resourcePopupStore.assetExploreOnlyRef.set(request.openExplore === true);
    this.resourcePopupStore.resourceAssetViewIdRef.set(request.assetViewId?.trim() || null);
    if (request.openExplore) {
      this.openInitialExplorePopup();
    }
  }

  private openStandaloneAssetExploreRequest(
    request: Extract<ActivitiesNavigationRequest, { type: 'assetExplore' }>
  ): void {
    const type = request.assetType === AppConstants.ASSET_TYPE_ACCOMMODATION || request.assetType === AppConstants.ASSET_TYPE_SUPPLIES
      ? request.assetType
      : AppConstants.ASSET_TYPE_TRANSPORT;
    const requestedAssetId = `${request.assetId ?? ''}`.trim();
    const initialCard = request.fallbackAsset
      ?? this.assetStore.findAsset(requestedAssetId)
      ?? null;
    if (request.viewOnly && requestedAssetId && initialCard) {
      this.resourcePopupStore.closeResourcePopup();
      this.resourcePopupStore.assetExploreOnlyRef.set(true);
      void this.openReadonlyStandaloneAssetEditor(initialCard, requestedAssetId);
      return;
    }
    const now = new Date();
    const end = new Date(now);
    end.setHours(end.getHours() + 2);
    const startAtIso = `${request.startAtIso ?? ''}`.trim() || UiDateUtils.toIsoDateTimeLocal(now);
    const endAtIso = `${request.endAtIso ?? ''}`.trim() || UiDateUtils.toIsoDateTimeLocal(end);
    const subEvent: ContractTypes.SubEventDTO = {
      id: `asset-explore-${this.activeUser().id || 'user'}`,
      name: 'Asset Explore',
      description: '',
      startAt: startAtIso,
      endAt: endAtIso,
      optional: true,
      capacityMin: 0,
      capacityMax: 0,
      membersAccepted: 0,
      membersPending: 0,
      carsPending: 0,
      accommodationPending: 0,
      suppliesPending: 0,
      carsAccepted: 0,
      accommodationAccepted: 0,
      suppliesAccepted: 0
    };
    this.openPopupContext({
      origin: 'chat',
      ownerId: this.activeUser().id,
      parentTitle: 'Assets',
      popupHeader: { title: 'assets', subtitle: null },
      subEvent,
      fallbackCardsByType: request.fallbackAsset ? { [type]: [this.cloneAsset(request.fallbackAsset)] } : {}
    }, type, { hydrate: false });
    this.resourcePopupStore.assetExploreOnlyRef.set(true);
    this.openInitialExplorePopup();
  }

  private async openReadonlyStandaloneAssetEditor(
    card: ResourceAssetDTO,
    assetId: string
  ): Promise<void> {
    const normalizedAssetId = assetId.trim() || card.id;
    const viewerUserId = `${this.activeUser().id ?? ''}`.trim();
    const generation = this.assetStore.openAssetEditorEdit({
      cardId: normalizedAssetId,
      form: AssetCardBuilder.buildAssetFormFromCard(card),
      visibility: AssetCardBuilder.visibilityFromCard(card),
      loading: Boolean(viewerUserId),
      readOnly: true,
      parentZIndex: this.parentZIndex()
    });
    await this.loadReadonlyAssetEditor(generation, normalizedAssetId, viewerUserId);
  }

  private async consumeSubEventResourceRequest(
    request: SubEventResourcePopupRequest,
    version: number
  ): Promise<void> {
    try {
      await this.openFromSubEventResourceRequest(request, version);
    } finally {
      if (this.resourcePopupStore.subEventResourcePopupRequest() === request) {
        this.resourcePopupStore.clearSubEventResourcePopupRequest();
      }
    }
  }

  private async openFromSubEventResourceRequest(
    request: SubEventResourcePopupRequest,
    version: number
  ): Promise<void> {
    if (request.type === 'Members') {
      const group = request.group ?? null;
      const scope = ActivityResourceBuilder.runtimeResourceScopeIdentity({
        ownerId: request.ownerId,
        subEventId: request.subEventId,
        groupId: group?.id,
        memberOwnerId: group?.memberOwnerId,
        memberOwnerType: group?.memberOwnerType,
        runtimeKind: request.runtimeKind,
        eventId: request.eventId
      });
      const owner = scope.memberOwner;
      const parentOwnerId = scope.eventId
        || this.parentEventOwnerId(request.ownerId, request.subEventId, group?.id);
      if (!owner) {
        return;
      }
      const groupLabel = group?.groupLabel?.trim() ?? '';
      const subEventTitle = this.requestSubEventTitle(request);
      this.memberMenuStore.requestActivitiesNavigation({
        type: 'members',
        ownerId: owner.ownerId,
        ownerType: owner.ownerType,
        parentOwnerId,
        parentOwnerType: 'event',
        eventId: parentOwnerId,
        subEventId: scope.isMainEvent ? '' : `${request.subEventId ?? ''}`.trim(),
        subtitle: groupLabel || subEventTitle || request.parentTitle?.trim() || 'Event',
        canManage: group?.canManage === true,
        viewOnly: group?.id ? group.canManage !== true : undefined,
        acceptedMembers: Math.max(0, Math.trunc(Number(group?.accepted) || 0)),
        pendingMembers: Math.max(0, Math.trunc(Number(group?.pending) || 0)),
        capacityTotal: Math.max(0, Math.trunc(Number(group?.capacityMax) || 0)),
        metricIdentity: this.scopeMetricIdentity(scope),
        onMembersChanged: group?.onMembersChanged
      });
      return;
    }

    const subEvent = this.subEventFromResourceRequest(request);
    if (!subEvent) {
      return;
    }
    const context = this.buildPopupContext(
      'subEventResource',
      request.ownerId.trim(),
      request.parentTitle?.trim() || 'Event',
      request.type,
      subEvent,
      request.group ?? null,
      undefined,
      request.popupHeader ?? null,
      request.assetOwnerUserId,
      request.viewOnly
    );
    const viewer = this.activeUser().id.trim();
    const assetOwnerUserId = context.assetOwnerUserId ?? viewer;
    const scope = await this.activityResourcesService.querySubEventResourceScope(
      context.ownerId,
      context.subEvent.id,
      assetOwnerUserId
    );
    if (this.destroyed || !this.isCurrentResourceView(version, viewer)
      || (scope && !this.matchesResourceScope(scope.viewerState, context, assetOwnerUserId))) {
      return;
    }
    this.openPopupContext(context, request.type, {
      hydrate: false,
      initialScope: scope
    });
  }

  private subEventFromResourceRequest(
    request: SubEventResourcePopupRequest
  ): ContractTypes.SubEventDTO | null {
    const subEventId = `${request.subEventId ?? ''}`.trim();
    if (!subEventId) {
      return null;
    }
    const header = request.subEventHeader ?? null;
    const name = this.requestSubEventTitle(request) || 'Sub Event';
    return ActivityResourceBuilder.runtimeResourceTarget({
      ownerId: request.ownerId,
      subEventId,
      runtimeKind: request.runtimeKind,
      eventId: request.eventId,
      name,
      description: `${header?.description ?? ''}`.trim(),
      location: `${header?.location ?? ''}`.trim(),
      startAt: `${header?.startAt ?? ''}`.trim(),
      endAt: `${header?.endAt ?? ''}`.trim()
    });
  }

  private requestSubEventTitle(request: SubEventResourcePopupRequest): string {
    const header = request.subEventHeader ?? null;
    return `${header?.title ?? header?.name ?? ''}`.trim();
  }

  private buildPopupContext(
    origin: ResourcePopupContext['origin'],
    ownerId: string,
    parentTitle: string,
    type: AppConstants.AssetType,
    rawSubEvent: ContractTypes.SubEventDTO,
    group: SubEventResourcePopupRequest['group'],
    fallbackCardsByType?: Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>>,
    popupHeader?: SubEventResourcePopupPresentationHeader | null,
    assetOwnerUserId?: string | null,
    viewOnly = false
  ): ResourcePopupContext {
    const subEvent = this.cloneSubEvent(rawSubEvent);
    const scopedSubEvent = group?.id
      ? this.applyGroupScopedAssetSnapshot(subEvent, type, group)
      : subEvent;

    return {
      origin,
      ownerId: ownerId.trim(),
      assetOwnerUserId: `${assetOwnerUserId ?? ''}`.trim() || undefined,
      viewOnly,
      parentTitle: parentTitle.trim() || 'Event',
      popupHeader: this.normalizePopupHeader(popupHeader, parentTitle),
      subEvent: scopedSubEvent,
      groupId: group?.id?.trim() || undefined,
      groupName: group?.groupLabel?.trim() || undefined,
      groupMemberOwnerId: `${group?.memberOwnerId ?? ''}`.trim() || undefined,
      groupMemberOwnerType: group?.memberOwnerType ?? undefined,
      fallbackCardsByType: this.cloneFallbackCards(fallbackCardsByType)
    };
  }

  private normalizePopupHeader(
    popupHeader: SubEventResourcePopupPresentationHeader | null | undefined,
    fallbackTitle: string
  ): SubEventResourcePopupPresentationHeader {
    const title = `${popupHeader?.title ?? ''}`.trim() || fallbackTitle.trim() || 'Event';
    const subtitle = `${popupHeader?.subtitle ?? ''}`.trim();
    return {
      title,
      subtitle: subtitle || null
    };
  }

  private openPopupContext(
    context: ResourcePopupContext,
    type: AppConstants.AssetType,
    options: {
      hydrate?: boolean;
      initialScope?: AppDTOs.ActivitySubEventResourceScopeDTO | null;
    } = {}
  ): void {
    this.hydrateOwnedAssetsForResourcePopup();
    this.resourcePopupStore.openResourcePopup(context, type, options.initialScope?.visibleStates ?? []);
    this.closeAssignPopup();
    if (options.initialScope) {
      this.resourcePopupStore.applyPersistedPopupState(options.initialScope.viewerState, 'resource');
    } else if (options.hydrate !== false) {
      this.hydratePopupResourceState(context);
    }
  }

  private openInitialExplorePopup(): void {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return;
    }
    this.showExplorePopup(context);
  }

  private matchesResourceScope(
    viewerState: AppDTOs.ActivitySubEventResourceStateRefDTO,
    context: ResourcePopupContext,
    assetOwnerUserId: string
  ): boolean {
    return viewerState.ownerId === context.ownerId && viewerState.subEventId === context.subEvent.id
      && viewerState.assetOwnerUserId === assetOwnerUserId;
  }

  private hydratePopupResourceState(context: ResourcePopupContext): void {
    const version = this.subEventResourceOpenVersion;
    const viewer = this.activeUser().id.trim();
    const ownerId = context.ownerId.trim();
    const subEventId = context.subEvent.id.trim();
    const assetOwnerUserId = context.assetOwnerUserId ?? viewer;
    if (!ownerId || !subEventId || !assetOwnerUserId) {
      return;
    }
    const applyScope = (scope: AppDTOs.ActivitySubEventResourceScopeDTO | null): void => {
      if (!scope || !this.isCurrentResourceView(version, viewer)) return;
      const activeContext = this.resourcePopupStore.popupContextRef();
      if (
        !activeContext
        || activeContext.ownerId !== ownerId
        || activeContext.subEvent.id !== subEventId
        || activeContext.groupId !== context.groupId
        || (activeContext.assetOwnerUserId ?? viewer) !== assetOwnerUserId
        || !this.matchesResourceScope(scope.viewerState, context, assetOwnerUserId)
      ) {
        return;
      }
      this.resourcePopupStore.setVisibleResourceStates(scope.visibleStates);
      this.resourcePopupStore.applyPersistedPopupState(scope.viewerState, 'resource');
      this.hydrateOwnedAssetsForResourcePopup();
    };
    void this.activityResourcesService
      .querySubEventResourceScope(ownerId, subEventId, assetOwnerUserId)
      .then(scope => applyScope(scope));
  }

  private hydrateOwnedAssetsForResourcePopup(): void {
    const activeUserId = this.activeUser().id.trim();
    if (!activeUserId) {
      return;
    }
    const ownerChanged = !this.assetStore.isActiveOwnerUser(activeUserId);
    if (ownerChanged) {
      this.assetStore.setActiveOwnerUserId(activeUserId);
      this.ownedAssetsHydration = undefined;
    }
    if (ownerChanged || !this.assetStore.assetCards().length) {
      const peekedCards = this.assetsService.peekOwnedAssetsByUser(activeUserId);
      if (ownerChanged || peekedCards.length) this.assetStore.applyAssetCards(peekedCards, { reloadList: false });
    }
    if (this.ownedAssetsHydration?.owner === activeUserId) return;
    const result = this.assetStore.refreshOwnedAssets(activeUserId, this.assetsService, () => this.activeUser().id);
    this.ownedAssetsHydration = { owner: activeUserId, result };
    void result.then(applied => {
      if (!applied && this.ownedAssetsHydration?.result === result) this.ownedAssetsHydration = undefined;
    });
  }

  private closeAssignPopup(): void {
    this.resourcePopupStore.pendingAssignSaveRef.set(null);
    this.resourcePopupStore.assignContextRef.set(null);
    this.resourcePopupStore.selectedAssignAssetIdsRef.set([]);
    this.assetPopupStore.basketVisibleRef.set(false);
    this.assetStore.closeAssetPopup();
    this.assetPopupStore.resetTicketState();
    this.assetPopupStore.primaryVisibleRef.set(false);
  }

  private buildPopupResourceState(
    context: ResourcePopupContext,
    edited?: ResourceAssetDTO
  ): AppDTOs.ActivitySubEventResourceStateDTO | null {
    const ownerId = context.ownerId.trim();
    const subEventId = context.subEvent.id.trim();
    const assetOwnerUserId = (context.assetOwnerUserId ?? this.activeUser().id).trim();
    if (!ownerId || !subEventId || !assetOwnerUserId) return null;

    const assetAssignmentIds: AppDTOs.ActivitySubEventAssetAssignmentIdsDTO = {};
    const assetSettingsByType: AppDTOs.ActivitySubEventAssetSettingsByTypeDTO = {};
    const fallbackAssetCardsByType: AppDTOs.ActivitySubEventResourceStateDTO['fallbackAssetCardsByType'] = {};
    AppConstants.ASSET_TYPES.forEach(type => {
      const snapshots: AppDTOs.AssetDetailDTO[] = [];
      const { ids, settings } = this.resolveStageAssignments(subEventId, type, {
        onResolved: asset => {
          if (this.assetStore.hasAsset(asset.id, type)) return;
          const source = edited?.type === type && edited.id === asset.id ? edited : asset;
          snapshots.push(AssetCardBuilder.resourceDetail(source.requests.length
            ? { ...source, requests: this.scopedRequestIndex(source, subEventId, ownerId).scoped }
            : source));
        }
      });
      assetAssignmentIds[type] = ids;
      assetSettingsByType[type] = { ...settings };
      fallbackAssetCardsByType[type] = snapshots;
    });
    const supplies = assetAssignmentIds[AppConstants.ASSET_TYPE_SUPPLIES]!;
    return {
      ownerId, subEventId, assetOwnerUserId, assetAssignmentIds, assetSettingsByType, fallbackAssetCardsByType,
      supplyContributionEntriesByAssetId: Object.fromEntries(supplies.map(id => [
        id, this.resourcePopupStore.supplyContributionEntries(subEventId, id).map(entry => ({ ...entry }))
      ]))
    };
  }

  closeResourcePopup(): void {
    this.subEventResourceOpenVersion += 1;
    this.resourcePopupStore.closeResourcePopup();
    this.closeAssignPopup();
  }

  popupTitle(): string {
    const context = this.resourcePopupStore.popupContextRef();
    const typeLabel = APP_STATIC_DATA.assetTypeLabels[this.resourcePopupStore.resourceFilterRef()];
    return `${context?.popupHeader?.title ?? ''}`.trim() || typeLabel;
  }

  popupSubtitle(): string {
    const context = this.resourcePopupStore.popupContextRef();
    return `${context?.popupHeader?.subtitle ?? ''}`.trim();
  }

  popupSummary(): string | null {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return null;
    }
    const metrics = this.subEventAssetCapacityMetrics(context.subEvent, this.resourcePopupStore.resourceFilterRef(), {
      normalizeStore: false
    });
    if (metrics.joined <= 0 && metrics.pending <= 0) {
      return null;
    }
    if (metrics.pending <= 0) {
      return `${metrics.joined} members`;
    }
    return `${metrics.joined} members · ${metrics.pending} pending`;
  }

  openResourceBadgeDetails(card: AppDTOs.SubEventResourceCardDTO, event?: Event): void {
    event?.stopPropagation();
    if (card.type === AppConstants.ASSET_TYPE_TRANSPORT || card.type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      void this.openAssetMembersPopup(card);
      return;
    }
    if (card.type === AppConstants.ASSET_TYPE_SUPPLIES) {
      this.openSupplyContributionsPopup(card, event);
    }
  }

  public readonly resourceAssetView = computed<ResourceAssetViewState | null>(() => {
    const viewId = `${this.resourcePopupStore.resourceAssetViewIdRef() ?? ''}`.trim();
    if (!viewId) {
      return null;
    }
    const context = this.resourcePopupStore.popupContextRef();
    const resources = this.activeResources();
    const card = resources?.byCardId?.get(viewId) ?? resources?.byAssetId.get(viewId);
    if (card && context) {
      const source = this.resolveSubEventAssignedAssetCard(context.subEvent.id, card.type as AppConstants.AssetType, card.sourceAssetId);
      return {
        card,
        mode: this.resourcePopupStore.resourceAssetViewModeRef(),
        source
      };
    }
    return null;
  });

  openResourceAssetView(
    card: AppDTOs.SubEventResourceCardDTO,
    _mode: 'view' | 'edit',
    event?: Event
  ): void {
    event?.stopPropagation();
    void this.openReadonlyResourceAssetEditor(card);
  }

  private async openReadonlyResourceAssetEditor(card: AppDTOs.SubEventResourceCardDTO): Promise<void> {
    const context = this.resourcePopupStore.popupContextRef();
    const assetId = `${card.sourceAssetId ?? ''}`.trim();
    if (!context || !assetId || !this.isAssignableAssetType(card.type)) {
      return;
    }
    const sourceCard = this.resolveSubEventAssignedAssetCard(context.subEvent.id, card.type, assetId);
    if (!sourceCard) {
      return;
    }
    this.resourcePopupStore.resourceAssetViewIdRef.set(null);
    this.resourcePopupStore.resourceAssetViewModeRef.set('view');
    this.resourcePopupStore.assetExplorePopupRef.set(null);
    const ownerUserId = `${sourceCard.ownerUserId ?? ''}`.trim();
    const generation = this.assetStore.openAssetEditorEdit({
      cardId: sourceCard.id,
      form: AssetCardBuilder.buildAssetFormFromCard(sourceCard),
      visibility: AssetCardBuilder.visibilityFromCard(sourceCard),
      loading: Boolean(ownerUserId),
      readOnly: true,
      parentZIndex: this.resourcePopupZIndex(),
      runtimeRoute: this.assignedAssetRuntimeRouteState(context.subEvent.id, card, sourceCard),
      runtimeAssignment: this.assignedAssetRuntimeAssignmentState(context.subEvent.id, card, sourceCard)
    });
    await this.loadReadonlyAssetEditor(generation, sourceCard.id, ownerUserId);
  }

  private async openBorrowedAssetPaymentSummary(card: AppDTOs.SubEventResourceCardDTO, event?: Event): Promise<void> {
    event?.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    const assetId = `${card.sourceAssetId ?? ''}`.trim();
    if (!context || !assetId || !this.isAssignableAssetType(card.type)) {
      return;
    }
    const sourceCard = this.resolveSubEventAssignedAssetCard(context.subEvent.id, card.type, assetId);
    const request = sourceCard
      ? this.findBorrowedAssetRequest(sourceCard, context.subEvent.id, this.activeUser().id, card.sourceRequestId)
      : null;
    if (!sourceCard || !request) {
      return;
    }
    const paymentSessionId = `${request.booking?.paymentSessionId ?? ''}`.trim();
    const version = this.subEventResourceOpenVersion;
    const editorGeneration = this.assetStore.assetFormLoadGeneration();
    const viewer = this.activeUser().id.trim();
    const paymentAudit = paymentSessionId
      ? await this.eventsService.loadCheckoutPaymentAudit(viewer, sourceCard.id, paymentSessionId)
      : null;
    if (!this.isCurrentResourceView(version, viewer) || editorGeneration !== this.assetStore.assetFormLoadGeneration()) {
      return;
    }
    const defaultRange = ActivityResourceBuilder.defaultAssetExploreRange(context.subEvent);
    const startAtIso = paymentAudit?.bookingStartAtIso?.trim() || request.booking?.startAtIso?.trim() || defaultRange.startAtIso;
    const endAtIso = paymentAudit?.bookingEndAtIso?.trim() || request.booking?.endAtIso?.trim() || defaultRange.endAtIso;
    const quantity = Math.max(1, Math.trunc(Number(paymentAudit?.bookingQuantity ?? request.booking?.quantity) || 1));
    const timeframe = ActivityResourceBuilder.assetRequestTimeframeLabel(startAtIso, endAtIso);
    const calculatedPricing = paymentAudit ? null : PricingBuilder.resolveAssetBorrowPricing({
      pricing: sourceCard.pricing,
      totalQuantity: this.assignedBorrowTotalQuantity(sourceCard, request),
      requestedQuantity: quantity,
      startAtIso,
      endAtIso,
      requests: sourceCard.requests,
      excludeRequestId: request.id
    });
    const recordedAmount = paymentAudit?.amount ?? request.booking?.totalAmount;
    const amount = Number.isFinite(recordedAmount)
      ? Math.max(0, Number(recordedAmount))
      : calculatedPricing?.amount ?? 0;
    const currency = paymentAudit?.currency?.trim() || request.booking?.currency?.trim()
      || calculatedPricing?.currency || sourceCard.pricing?.currency?.trim().toUpperCase() || 'USD';
    const rows = calculatedPricing && amount === calculatedPricing.amount
      ? calculatedPricing.rows
      : PricingBuilder.assetPaymentRows(paymentAudit, {
          key: paymentAudit ? 'base-payment-audit' : 'base-borrow',
          label: paymentAudit ? sourceCard.title : 'pricing.base',
          detail: timeframe, amount, currency
        }, 'base-payment-audit');
    const checkout: AssetEditorCheckoutState = {
      sourceId: sourceCard.id,
      mode: 'payment-summary',
      phase: 'payment',
      cancellationPolicy: paymentAudit?.cancellationPolicy ?? null,
      refundPreview: paymentAudit?.refundPreview ?? null,
      refundPolicyUnavailable: !paymentAudit,
      title: this.i18n.translate('event.checkout.payment.summary'),
      subtitle: sourceCard.title,
      dateRange: {
        startAt: startAtIso,
        endAt: endAtIso,
        precision: 'minute'
      },
      dateRangeModel: {
        mode: 'range',
        precision: 'minute',
        valueFormat: 'iso-date-time',
        range: {
          start: { label: this.i18n.translate('asset.borrow.start') },
          end: { label: this.i18n.translate('asset.borrow.end') }
        }
      },
      availableQuantity: quantity,
      pricingPreview: { rows, totalAmount: amount, currency },
      acceptedPolicyIds: [...(request.booking?.acceptedPolicyIds ?? [])],
      footerItems: [],
      busy: false,
      error: null,
      paymentProviderLabel: paymentAudit ? 'event.editor.payment.recorded' : null,
      paymentStatusLabel: paymentAudit
        ? (paymentAudit.auditKind === 'booking_price_revision'
          ? 'event.editor.payment.recorded.revised'
          : paymentAudit.status === 'approved' || paymentAudit.bookingStatus === 'joined'
            ? 'event.editor.payment.recorded.approved'
            : paymentAudit.status)
        : null,
      paymentNote: null
    };
    const ownerUserId = `${sourceCard.ownerUserId ?? ''}`.trim();
    const generation = this.assetStore.openAssetEditorEdit({
      cardId: sourceCard.id,
      form: AssetCardBuilder.buildAssetFormFromCard(sourceCard),
      visibility: AssetCardBuilder.visibilityFromCard(sourceCard),
      loading: Boolean(ownerUserId),
      readOnly: true,
      parentZIndex: this.resourcePopupZIndex(),
      runtimeAssignment: {
        quantity,
        quantityMax: quantity,
        quantityLabel: this.i18n.translate('quantity'),
        quantityDescription: timeframe,
        editable: false
      },
      checkout
    });
    await this.loadReadonlyAssetEditor(generation, sourceCard.id, ownerUserId);
  }

  private assignedAssetRuntimeRouteState(
    subEventId: string,
    card: AppDTOs.SubEventResourceCardDTO,
    sourceCard: ResourceAssetDTO
  ): AssetEditorRuntimeRouteState | null {
    const assetId = `${card.sourceAssetId ?? sourceCard.id ?? ''}`.trim();
    if (card.type !== AppConstants.ASSET_TYPE_TRANSPORT || sourceCard.type !== AppConstants.ASSET_TYPE_TRANSPORT || !assetId) {
      return null;
    }
    const routeSettings = this.visibleAssignedAssetSettings(
      subEventId,
      AppConstants.ASSET_TYPE_TRANSPORT,
      assetId,
      card.assetOwnerUserId
    ) ?? null;
    const routes = this.resolveViewableCarRoutes(routeSettings?.routes, card.routes, sourceCard.routes);
    return {
      routeEnabled: routeSettings?.routeEnabled ?? routes.length > 0,
      routes,
      editable: !card.sourceRequestId
        && this.canEditAssignedAssetRuntimeAssignment(subEventId, sourceCard, assetId),
      title: this.i18n.translate('route'),
      subtitle: this.i18n.translate('asset.assignment.route.subtitle'),
      openLabel: this.i18n.translate('asset.assignment.route.open'),
      emptyLabel: this.i18n.translate('asset.assignment.route.empty'),
      readOnlyEmptyLabel: this.i18n.translate('asset.assignment.route.empty'),
      popupTitle: this.i18n.translateParams('asset.assignment.route.popup.title', { asset: card.title }),
      popupSubtitle: this.i18n.translate('asset.assignment.route.popup.subtitle'),
      parentZIndex: this.resourcePopupZIndex()
    };
  }

  private assignedAssetRuntimeAssignmentState(
    subEventId: string,
    card: AppDTOs.SubEventResourceCardDTO,
    sourceCard: ResourceAssetDTO
  ): AssetEditorRuntimeAssignmentState | null {
    const assetId = `${card.sourceAssetId ?? sourceCard.id ?? ''}`.trim();
    if (!assetId || !this.isAssignableAssetType(card.type) || sourceCard.type !== card.type) {
      return null;
    }
    const type = card.type;
    const assignment = this.visibleAssignedAssetSettings(
      subEventId,
      type,
      assetId,
      card.assetOwnerUserId
    );
    const bounds = this.assignedRuntimeQuantityBounds(
      sourceCard,
      subEventId,
      assignment,
      card.sourceRequestId
    );
    const quantity = AssetCardBuilder.runtimeQuantity(
      card.sourceRequestId ? bounds.reservedQuantity : assignment?.quantity,
      bounds.quantityMax,
      bounds.reservedQuantity
    );
    const editable = !card.sourceRequestId
      && this.canEditAssignedAssetRuntimeAssignment(subEventId, sourceCard, assetId);
    const runtimeState: AssetEditorRuntimeAssignmentState = {
      quantity,
      quantityMax: bounds.quantityMax,
      quantityLabel: this.i18n.translate('asset.assignment.quantity'),
      quantityReadOnly: true,
      editable
    };
    if (editable) {
      const version = this.subEventResourceOpenVersion;
      const viewer = this.activeUser().id.trim();
      runtimeState.onChange = nextQuantity => {
        if (!this.isCurrentResourceView(version, viewer)) {
          return;
        }
        this.assetStore.setAssetEditorRuntimeAssignmentState({
          quantityDescription: this.assignedRuntimeQuantityDescription(
            bounds.quantityMax,
            nextQuantity,
            sourceCard,
            bounds.reservation
          )
        });
      };
      runtimeState.onSave = state => this.saveAssignedAssetRuntimeAssignment(
        version,
        viewer,
        subEventId,
        type,
        assetId,
        state
      );
    }
    return runtimeState;
  }

  private canEditAssignedAssetRuntimeAssignment(
    subEventId: string,
    sourceCard: ResourceAssetDTO,
    assetId: string
  ): boolean {
    const activeUserId = this.activeUser().id.trim();
    if (!activeUserId || this.resourcePopupStore.popupContextRef()?.viewOnly) {
      return false;
    }
    if (this.isAssetOwnedByActiveUser(sourceCard, activeUserId)) {
      return true;
    }
    const managerUserId = this.assignedAssetManagerUserId(subEventId, sourceCard.type, assetId);
    if (managerUserId === activeUserId) {
      return true;
    }
    const request = this.findAssignedAssetJoinRequest(sourceCard, subEventId, activeUserId);
    return request !== null;
  }

  closeResourceAssetView(event?: Event): void {
    event?.stopPropagation();
    if (this.resourcePopupStore.resourceAssetViewReturnToChatRef()) {
      this.closeResourcePopup();
      return;
    }
    this.resourcePopupStore.resourceAssetViewIdRef.set(null);
    this.resourcePopupStore.resourceAssetViewModeRef.set('view');
  }

  async openAssetMembersPopup(card: AppDTOs.SubEventResourceCardDTO, event?: Event): Promise<void> {
    event?.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    if (!context || !card.sourceAssetId || !AppConstants.isAssetType(card.type)) {
      return;
    }
    const sourceCard = this.resolveSubEventAssignedAssetCard(context.subEvent.id, card.type, card.sourceAssetId);
    if (!sourceCard) {
      return;
    }
    const assetType: AppConstants.AssetType = card.type;
    const assignmentSettings = this.visibleAssignedAssetSettings(
      context.subEvent.id,
      assetType,
      card.sourceAssetId,
      card.assetOwnerUserId
    );
    const managerUserId = assignmentSettings?.addedByUserId?.trim() || null;
    const fallbackMembers = this.assetMemberEntries(
      sourceCard, managerUserId, context.subEvent.id, context.ownerId, card.sourceRequestId ?? undefined
    );
    const acceptedMembers = fallbackMembers.reduce((count, member) => count + Number(member.status === 'accepted'), 0);
    const pendingMembers = fallbackMembers.length - acceptedMembers;
    const capacityTotal = this.assignedAssetOccupancyCapacityTotal(sourceCard, assignmentSettings);
    const subtitle = `${sourceCard.title} · ${this.subEventDisplayName(context.subEvent) || 'Sub Event'}`;
    const parentOwner = this.resourceMemberParent(context);
    const activeUserId = this.activeUser().id.trim();
    const index = this.groupedRequests(sourceCard, context.subEvent.id, context.ownerId);
    const scopedBorrowAsset = index.hasBorrow;
    const version = this.subEventResourceOpenVersion;
    const canTakeOverScopedAsset = scopedBorrowAsset
      && managerUserId !== null
      && managerUserId !== activeUserId
      && index.byUser.get(activeUserId)?.acceptedBorrow === true
      && !index.byUser.get(managerUserId)?.acceptedBorrow;
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'members',
      ownerId: sourceCard.id,
      ownerType: 'asset',
      assetRequestId: card.sourceRequestId ?? undefined,
      parentOwnerId: parentOwner.ownerId,
      parentOwnerType: parentOwner.ownerType,
      eventId: context.ownerId,
      subEventId: context.subEvent.id,
      resourceType: assetType,
      assetOwnerUserId: `${sourceCard.ownerUserId ?? card.assetOwnerUserId ?? ''}`.trim(),
      scopedBorrowAsset,
      canTakeOverAsset: !context.viewOnly && (canTakeOverScopedAsset || (sourceCard.menuActions ?? []).includes('takeOver')),
      subtitle,
      canManage: !context.viewOnly && this.canManageAssignedAssetMembers(sourceCard, context.subEvent.id),
      viewOnly: context.viewOnly === true,
      acceptedMembers,
      pendingMembers,
      capacityMin: Math.max(0, Math.trunc(Number(assignmentSettings?.capacityMin) || 0)),
      capacityTotal,
      members: fallbackMembers,
      onMembersChanged: (_members, statusChange, totals) => {
        if (!this.isCurrentResourceView(version, activeUserId)) return;
        if (!statusChange && !card.sourceRequestId) {
          this.activityStore.emitActivityMembersSync({
            id: sourceCard.id,
            eventId: context.ownerId,
            subEventId: context.subEvent.id,
            acceptedMembers: totals.acceptedMembers,
            pendingMembers: totals.pendingMembers,
            capacityTotal: Math.max(totals.acceptedMembers, capacityTotal)
          });
        }
        this.hydratePopupResourceState(context);
      },
      onTakeOverAsset: canTakeOverScopedAsset && managerUserId
        ? () => {
            if (this.isCurrentResourceView(version, activeUserId)) this.openScopedAssetTakeOver(card, sourceCard, managerUserId);
          }
        : undefined
    });
  }

  openSupplyContributionsPopup(card: AppDTOs.SubEventResourceCardDTO, event?: Event): void {
    event?.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    if (!context || card.type !== AppConstants.ASSET_TYPE_SUPPLIES || !card.sourceAssetId) {
      return;
    }
    this.resourcePopupStore.supplyPopupRef.set({
      subEventId: context.subEvent.id,
      assetId: card.sourceAssetId,
      assetOwnerUserId: `${card.assetOwnerUserId ?? this.activeUser().id}`.trim(),
      title: card.title,
      accepted: Math.max(0, Math.trunc(Number(card.accepted) || 0)),
      capacityMin: Math.max(0, Math.trunc(Number(this.visibleAssignedAssetSettings(
        context.subEvent.id,
        AppConstants.ASSET_TYPE_SUPPLIES,
        card.sourceAssetId,
        card.assetOwnerUserId
      )?.capacityMin) || 0)),
      capacityTotal: Math.max(0, Math.trunc(Number(card.capacityTotal) || 0))
    });
    this.resourcePopupStore.bringDialogRef.set(null);
  }

  selectResourceFilter(filter: AppConstants.SubEventResourceFilter): void {
    if (filter === 'Members') {
      return;
    }
    this.resourcePopupStore.resourceFilterRef.set(filter);
    this.resourcePopupStore.resourceAssetViewIdRef.set(null);
    this.resourcePopupStore.resourceAssetViewModeRef.set('view');
    this.closeAssignedAssetJoinDialog();
    this.resourcePopupStore.assetExploreBorrowDialogRef.set(null);
    this.resourcePopupStore.assetExplorePopupRef.set(null);
  }

  private resourcesFor(type: AppConstants.AssetType) {
    return computed(() => {
      const context = this.resourcePopupStore.popupContextRef();
      if (!context) return null;
      // Membership counts change in place. Only removals and restorations change the list itself.
      this.activityStore.resourceAssignmentRevision();
      return this.resourceCardsForType(context, type);
    });
  }

  private readonly resourcesByType = {
    Transport: this.resourcesFor(AppConstants.ASSET_TYPE_TRANSPORT),
    Accommodation: this.resourcesFor(AppConstants.ASSET_TYPE_ACCOMMODATION),
    Supplies: this.resourcesFor(AppConstants.ASSET_TYPE_SUPPLIES)
  };

  private readonly activeResources = computed(() => this.resourcesByType[this.resourcePopupStore.resourceFilterRef()]());

  readonly resourceCards = computed(() => this.activeResources()?.cards ?? []);

  private resourceCardsForType(context: ResourcePopupContext, type: AppConstants.AssetType) {
    const visibleStates = this.visibleResourceStates(context);
    const states = visibleStates.length > 0
      ? visibleStates
      : [this.currentViewerResourceState(context, type)];
    const members = untracked(this.activityStore.activityMembersSyncByOwnerId);
    const cardsByAssignment = new Map<string, AppDTOs.SubEventResourceCardDTO & { sourceAssetId: string }>();
    // Only chat deep links address a specific booking by the generated card ID.
    const byCardId = context.origin === 'chat' ? new Map<string, AppDTOs.SubEventResourceCardDTO & { sourceAssetId: string }>() : null;
    let hasBookings = false;
    for (const state of states) {
      const fallbackCardById = 'cardsById' in state ? state.cardsById : new Map<string, ResourceAssetDTO>();
      if ('fallbackAssetCardsByType' in state) {
        state.fallbackAssetCardsByType?.[type]?.forEach(card => fallbackCardById.set(card.id, card));
      }
      for (const assetId of state.assetAssignmentIds[type] ?? []) {
        if (this.assignedAssetMembersSync(assetId, context, members)?.resourceAssignmentRemoved) {
          continue;
        }
        const card = fallbackCardById.get(assetId)
          ?? this.assetStore.findAsset(assetId, type);
        if (!card) {
          continue;
        }
        const assignmentSettings = state.assetSettingsByType[type]?.[card.id];
        const managerUserId = assignmentSettings?.addedByUserId?.trim() || null;
        const borrowRequests = this.assignedBorrowRequestsForCards(
          card,
          context.subEvent.id,
          managerUserId
        );
        if (borrowRequests.length) hasBookings = true;
        const instances: Array<AppDTOs.AssetMemberRequestDTO | null> = borrowRequests.length > 0
          ? borrowRequests
          : [null];
        for (const request of instances) {
          const assignmentKey = request ? `${card.id}:request:${request.id}` : card.id;
          const existing = cardsByAssignment.get(assignmentKey);
          const requestQuantity = request
            ? AssetCardBuilder.positiveQuantity(request.booking?.quantity)
            : null;
          const counts = request ? {
            accepted: request.status === 'accepted' ? 1 : 0,
            pending: request.status === 'pending' ? 1 : 0
          } : this.assetMemberCounts(card, context.subEvent.id, managerUserId);
          const accepted = !request && card.type === AppConstants.ASSET_TYPE_SUPPLIES
            ? this.resourcePopupStore.visibleSupplyCount(context.ownerId, context.subEvent.id, card.id)
            : counts.accepted;
          const row = {
            id: request
              ? `subevent-${state.assetOwnerUserId}-${card.id}-${request.id}`
              : `subevent-${state.assetOwnerUserId}-${card.id}`,
            type: card.type,
            sourceAssetId: card.id,
            sourceRequestId: request?.id ?? null,
            bookingStartAtIso: request?.booking?.startAtIso ?? null,
            bookingEndAtIso: request?.booking?.endAtIso ?? null,
            bookingQuantity: requestQuantity,
            assetOwnerUserId: `${card.ownerUserId ?? ''}`.trim() || state.assetOwnerUserId,
            assetManagerUserId: managerUserId,
            title: card.title,
            subtitle: card.subtitle,
            city: card.city,
            details: ActivityResourceBuilder.assetDetailText(card),
            imageUrl: card.imageUrl,
            sourceLink: ActivityResourceBuilder.assetSourceLink(card),
            routes: this.assignedResourceCardRoutes(card, assignmentSettings),
            capacityTotal: Math.max(
              existing?.capacityTotal ?? 0,
              requestQuantity === null
                ? this.assignedAssetOccupancyCapacityTotal(card, assignmentSettings)
                : Math.max(0, Math.trunc(Number(card.capacityTotal) || 0)) * requestQuantity
            ),
            accepted: Math.max(existing?.accepted ?? 0, accepted),
            pending: Math.max(existing?.pending ?? 0, counts.pending),
            isMembers: false
          };
          if (existing && existing.id !== row.id) byCardId?.delete(existing.id);
          cardsByAssignment.set(assignmentKey, row);
          byCardId?.set(row.id, row);
        }
      }
    }
    const cards = [...cardsByAssignment.values()];
    // Without individual bookings, assignment keys are already the asset IDs.
    const byAssetId = hasBookings ? this.numberBookings(cards) : cardsByAssignment;
    return { cards, byAssetId, byCardId };
  }

  private numberBookings(cards: (AppDTOs.SubEventResourceCardDTO & { sourceAssetId: string })[]) {
    const firstByAsset = new Map<string, AppDTOs.SubEventResourceCardDTO & { sourceAssetId: string }>();
    const sequence = new Map<string, number>();
    cards.forEach(card => {
      const id = card.sourceAssetId;
      const first = firstByAsset.get(id);
      if (!first) {
        firstByAsset.set(id, card);
        return;
      }
      const number = (sequence.get(id) ?? 1) + 1;
      sequence.set(id, number);
      if (number === 2) first.title += ' #1';
      card.title += ' #' + number;
    });
    return firstByAsset;
  }

  private requestUserId(request: AppDTOs.AssetMemberRequestDTO): string {
    return ActivityUtils.resolveAssetRequestUserId(request, this.requestUsers);
  }

  private assignedBorrowRequestsForCards(
    card: ResourceAssetDTO,
    subEventId: string,
    managerUserId: string | null
  ): AppDTOs.AssetMemberRequestDTO[] {
    const normalizedManagerUserId = `${managerUserId ?? ''}`.trim();
    if (!normalizedManagerUserId) {
      return [];
    }
    const user = this.groupedRequests(card, subEventId).byUser.get(normalizedManagerUserId);
    if (!user?.borrows) return [];
    // Preserve the original order for direct booking lookups.
    user.orderedBookings ??= user.borrows
      .filter(request => request.status === 'accepted' || request.status === 'pending')
      .map(request => ({ request, time: UiDateUtils.dateTimeMs(request.requestedAtIso) ?? 0 }))
      .sort((left, right) => left.time - right.time || left.request.id.localeCompare(right.request.id))
      .map(entry => entry.request);
    return user.orderedBookings;
  }

  private visibleResourceStates(context: ResourcePopupContext): AppDTOs.ActivitySubEventResourceStateDTO[] {
    return this.resourcePopupStore.visibleResourceStates().filter(state => (
      state.ownerId === context.ownerId
      && state.subEventId === context.subEvent.id
    ));
  }

  private currentViewerResourceState(context: ResourcePopupContext, type: AppConstants.AssetType) {
    const cardsById = new Map<string, ResourceAssetDTO>();
    const { ids, settings } = this.resolveStageAssignments(context.subEvent.id, type, {
      normalizeStore: false, onResolved: asset => cardsById.set(asset.id, asset)
    });
    return {
      assetOwnerUserId: (context.assetOwnerUserId ?? this.activeUser().id).trim(),
      assetAssignmentIds: { [type]: ids },
      assetSettingsByType: { [type]: settings },
      cardsById
    };
  }

  private visibleAssignedAssetSettings(
    subEventId: string,
    type: AppConstants.AssetType,
    assetId: string,
    assetOwnerUserId?: string | null
  ): AppDTOs.SubEventAssignedAssetSettingsDTO | undefined {
    return this.resourcePopupStore.visibleAssignmentSettings(subEventId, type, assetId, assetOwnerUserId)
      ?? this.resolveStageAssignments(subEventId, type).settings[assetId];
  }

  private assignedResourceCardRoutes(
    card: ResourceAssetDTO,
    settings: AppDTOs.SubEventAssignedAssetSettingsDTO | undefined
  ): string[] {
    if (card.type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return ActivityResourceBuilder.normalizeAssetRoutes(card.type, card.routes);
    }
    if (card.type !== AppConstants.ASSET_TYPE_TRANSPORT) {
      return ActivityResourceBuilder.normalizeAssetRoutes(card.type, settings?.routes ?? card.routes);
    }
    const routes = ActivityResourceBuilder.normalizeAssetRoutes(card.type, settings?.routes ?? card.routes);
    const routeEnabled = settings?.routeEnabled ?? routes.length > 0;
    return routeEnabled ? routes : [];
  }

  private assignedAssetManagerUserId(
    subEventId: string,
    type: AppConstants.AssetType,
    assetId: string
  ): string | null {
    const managerUserId = `${this.visibleAssignedAssetSettings(subEventId, type, assetId)?.addedByUserId ?? ''}`.trim();
    return managerUserId || null;
  }

  private isAssetOwnedByActiveUser(
    card: ResourceAssetDTO,
    activeUserId = this.activeUser().id.trim(),
    ownerUserId = `${card.ownerUserId ?? ''}`.trim()
  ): boolean {
    if (`${card.ownerReleasedAtIso ?? ''}`.trim()) {
      return false;
    }
    return ownerUserId.length > 0
      ? ownerUserId === activeUserId
      : this.assetStore.hasAsset(card.id, card.type);
  }

  private canManageAssignedAssetMembers(
    card: ResourceAssetDTO,
    subEventId: string,
    activeUserId = this.activeUser().id.trim()
  ): boolean {
    if (!activeUserId) {
      return false;
    }
    if (this.isAssetOwnedByActiveUser(card, activeUserId)) {
      return true;
    }
    return this.assignedAssetManagerUserId(subEventId, card.type, card.id) === activeUserId;
  }

  private isSubEventScopedAssetRequest(
    request: AppDTOs.AssetMemberRequestDTO,
    subEventId: string,
    eventId: string
  ): boolean {
    return ActivityResourceBuilder.isSubEventScopedAssetRequest(request, subEventId, eventId);
  }

  // A new server snapshot replaces the request array. Keep only the most
  // recent event and stage per array, and index the fields actually requested.
  private readonly requestIndexes = new WeakMap<ResourceAssetDTO['requests'], {
    eventId: string;
    subEventId: string;
    scoped: AppDTOs.AssetMemberRequestDTO[];
    byId?: Map<string, AppDTOs.AssetMemberRequestDTO>;
    shares?: { card: ResourceAssetDTO; manager: string | null; users: () => ReadonlySet<string> };
    grouped?: () => ReturnType<EventResourcePopupComponent['indexAssetRequests']>;
  }>();

  private scopedRequestIndex(
    card: ResourceAssetDTO,
    subEventId: string,
    eventId = `${this.resourcePopupStore.popupContextRef()?.ownerId ?? ''}`.trim()
  ) {
    const { requests } = card;
    let index = this.requestIndexes.get(requests);
    if (!index || index.eventId !== eventId || index.subEventId !== subEventId) {
      const scoped = requests.filter(request => this.isSubEventScopedAssetRequest(request, subEventId, eventId));
      index = { eventId, subEventId, scoped };
      this.requestIndexes.set(requests, index);
    }
    return index;
  }

  private scopedRequestById(card: ResourceAssetDTO, subEventId: string, id: string, eventId?: string) {
    const index = this.scopedRequestIndex(card, subEventId, eventId);
    if (!index.byId) {
      const byId = new Map<string, AppDTOs.AssetMemberRequestDTO>();
      index.scoped.forEach(request => {
        if (!byId.has(request.id)) byId.set(request.id, request);
      });
      index.byId = byId;
    }
    return index.byId.get(id) ?? null;
  }

  private groupedRequests(card: ResourceAssetDTO, subEventId: string, eventId?: string) {
    const index = this.scopedRequestIndex(card, subEventId, eventId);
    // Name-only legacy requests track directory changes through requestUserId.
    index.grouped ??= computed(() => this.indexAssetRequests(index.scoped));
    return index.grouped();
  }

  private indexAssetRequests(requests: ResourceAssetDTO['requests']) {
    type Request = AppDTOs.AssetMemberRequestDTO;
    const byUser = new Map<string, {
      join?: Request;
      reservation?: Request;
      borrows?: Request[];
      orderedBookings?: Request[];
      acceptedBorrow?: boolean;
    }>();
    let manual: Request | undefined;
    let applied: Request | undefined;
    let hasBorrow = false;
    requests.forEach(request => {
      const id = this.requestUserId(request);
      let user = byUser.get(id);
      if (!user) byUser.set(id, user = {});
      if (request.requestKind === 'manual') {
        manual ??= request;
        user.reservation ??= request;
        return;
      }
      user.join ??= request;
      if (request.requestKind !== 'borrow') return;
      hasBorrow = true;
      if (request.booking?.inventoryApplied === true) applied ??= request;
      user.reservation ??= request;
      (user.borrows ??= []).push(request);
      // Takeover rights require an explicit account, never a legacy name match.
      if (request.userId && request.status === 'accepted') user.acceptedBorrow = true;
    });
    return { byUser, hasBorrow, fallback: applied ?? manual ?? null };
  }

  private findAssignedAssetJoinRequest(
    card: ResourceAssetDTO,
    subEventId: string,
    activeUserId = this.activeUser().id
  ): AppDTOs.AssetMemberRequestDTO | null {
    return this.groupedRequests(card, subEventId).byUser.get(activeUserId)?.join ?? null;
  }

  private findBorrowedAssetRequest(
    card: ResourceAssetDTO,
    subEventId: string,
    activeUserId = this.activeUser().id,
    requestId?: string | null
  ): AppDTOs.AssetMemberRequestDTO | null {
    const id = requestId?.trim();
    if (!id) return this.groupedRequests(card, subEventId).byUser.get(activeUserId)?.borrows?.[0] ?? null;
    const request = this.scopedRequestById(card, subEventId, id);
    return request?.requestKind === 'borrow' && this.requestUserId(request) === activeUserId ? request : null;
  }

  private assignedAssetShareMemberCount(
    card: ResourceAssetDTO, subEventId: string, activeUserId: string, managerUserId: string | null
  ): number {
    const index = this.scopedRequestIndex(card, subEventId);
    if (index.shares?.card !== card || index.shares.manager !== managerUserId) {
      // The visible manager may be synthetic. Use the same membership rules as the roster.
      const users = computed(() => {
        const ids = new Set<string>();
        this.assetRequestsForView(card, subEventId, managerUserId, index.eventId).forEach(request => {
          if (request.status !== 'accepted' && request.status !== 'pending' && request.requestKind !== 'manual') return;
          const id = this.requestUserId(request);
          if (id?.trim()) ids.add(id);
        });
        return ids;
      });
      index.shares = { card, manager: managerUserId, users };
    }
    const users = index.shares.users();
    return Math.max(1, users.size + Number(Boolean(activeUserId.trim()) && !users.has(activeUserId)));
  }

  private assetRequestsForView(
    card: ResourceAssetDTO,
    subEventId: string,
    managerUserId: string | null = null,
    eventId = `${this.resourcePopupStore.popupContextRef()?.ownerId ?? ''}`.trim(),
    bookingId?: string
  ): AppDTOs.AssetMemberRequestDTO[] {
    const selected = bookingId ? this.scopedRequestById(card, subEventId, bookingId, eventId) : null;
    if (bookingId && !selected) return [];
    const requests = selected ? [selected] : this.scopedRequestIndex(card, subEventId, eventId).scoped;
    const normalizedManagerUserId = `${managerUserId ?? ''}`.trim();
    if (!normalizedManagerUserId) {
      return requests;
    }
    const ownerUserId = `${card.ownerUserId ?? ''}`.trim();
    if (ownerUserId && normalizedManagerUserId !== ownerUserId) {
      return requests;
    }
    if (`${card.ownerReleasedAtIso ?? ''}`.trim() && normalizedManagerUserId === ownerUserId) {
      return requests;
    }
    const managerOwnsAsset = this.isAssetOwnedByActiveUser(card, normalizedManagerUserId, ownerUserId);
    let hasManager = false;
    const visibleRequests = managerOwnsAsset
      ? requests.filter(request => {
          if (this.requestUserId(request) !== normalizedManagerUserId) return true;
          if (request.status !== 'accepted' && request.requestKind !== 'manual') return false;
          hasManager = true;
          return true;
        })
      : requests;
    // A card tied to one booking never includes the synthetic manager row.
    if (selected || hasManager || (!managerOwnsAsset
      && this.groupedRequests(card, subEventId, eventId).byUser.has(normalizedManagerUserId))) {
      return visibleRequests;
    }
    const managerUser = this.usersService.peekCachedUserById(normalizedManagerUserId) ?? this.createFallbackUser(normalizedManagerUserId);
    return [
      {
        id: `manual:${subEventId}:${card.id}`,
        userId: managerUser.id,
        name: managerUser.name,
        initials: managerUser.initials,
        gender: managerUser.gender,
        status: managerOwnsAsset ? 'accepted' : 'pending',
        note: managerOwnsAsset ? 'Managing this asset for the sub-event.' : 'Waiting for lender approval.',
        requestKind: managerOwnsAsset ? 'manual' : 'borrow',
        requestedAtIso: '',
        booking: {
          subEventId
        }
      },
      ...visibleRequests
    ];
  }

  private resolveAssignedAssetJoinPricing(
    card: ResourceAssetDTO,
    subEvent: ContractTypes.SubEventDTO,
    activeUserId: string
  ): AssignedAssetJoinPricingPreview {
    const managerUserId = this.assignedAssetManagerUserId(subEvent.id, card.type, card.id);
    const startAtIso = `${subEvent.startAt ?? ''}`.trim();
    const endAtIso = `${subEvent.endAt ?? ''}`.trim();
    const normalized = PricingBuilder.compactPricingConfig(card.pricing, {
      context: 'asset',
      allowSlotFeatures: false
    });
    const basePricing = PricingBuilder.resolveAssetBorrowPricing({
      pricing: card.pricing,
      totalQuantity: AssetCardBuilder.storedQuantityValue(card),
      requestedQuantity: 1,
      startAtIso,
      endAtIso,
      requests: card.requests
    });
    const shareMemberCount = this.assignedAssetShareMemberCount(card, subEvent.id, activeUserId, managerUserId);
    if (!normalized.enabled || basePricing.amount <= 0) {
      return {
        totalAmount: 0,
        shareAmount: 0,
        shareMemberCount,
        currency: basePricing.currency,
        chargeType: normalized.chargeType
      };
    }
    const totalAmount = normalized.chargeType === 'per_attendee'
      ? Math.round(basePricing.amount * shareMemberCount * 100) / 100
      : basePricing.amount;
    const shareAmount = normalized.chargeType === 'per_attendee'
      ? basePricing.amount
      : Math.round((totalAmount / Math.max(1, shareMemberCount)) * 100) / 100;
    return {
      totalAmount,
      shareAmount,
      shareMemberCount,
      currency: basePricing.currency,
      chargeType: normalized.chargeType
    };
  }

  openResourceMap(card: AppDTOs.SubEventResourceCardDTO, event?: Event): void {
    event?.stopPropagation();
    if (card.type !== AppConstants.ASSET_TYPE_TRANSPORT && card.type !== AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return;
    }
    const routes = ActivityResourceBuilder.normalizeAssetRoutes(card.type as AppConstants.AssetType, card.routes);
    if (card.type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      this.openGoogleMapsSearch(routes[0] || card.city);
      return;
    }
    this.openGoogleMapsDirections(routes);
  }

  join(card: AppDTOs.SubEventResourceCardDTO, event: Event): void {
    event.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    if (
      !context
      || !card.sourceAssetId
    ) {
      return;
    }
    const type = card.type === AppConstants.ASSET_TYPE_TRANSPORT || card.type === AppConstants.ASSET_TYPE_ACCOMMODATION
      ? card.type
      : null;
    if (!type) {
      return;
    }
    const sourceCard = this.resolveSubEventAssignedAssetCard(context.subEvent.id, type, card.sourceAssetId);
    if (!sourceCard) {
      return;
    }
    const viewerUserId = this.activeUser().id;
    const existingRequest = this.findAssignedAssetJoinRequest(sourceCard, context.subEvent.id, viewerUserId);
    const dialog: AssignedAssetJoinDialogState = {
      viewerUserId,
      cardId: card.id,
      type,
      sourceAssetId: sourceCard.id,
      acceptedPolicyIds: AssetCardBuilder.initialAssetPolicyIds(sourceCard, existingRequest?.booking?.acceptedPolicyIds),
      busy: false,
      error: null
    };
    this.resourcePopupStore.assignedAssetJoinDialogRef.set(dialog);
    void this.openAssignedAssetJoinCheckoutEditor(card, sourceCard, dialog);
  }

  private openScopedAssetTakeOver(
    resourceCard: AppDTOs.SubEventResourceCardDTO,
    sourceCard: ResourceAssetDTO,
    previousManagerUserId: string
  ): void {
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    if (!context || !activeUserId || !previousManagerUserId.trim()) {
      return;
    }
    const successorRequest = this.findBorrowedAssetRequest(sourceCard, context.subEvent.id, activeUserId);
    if (!successorRequest || successorRequest.status !== 'accepted') {
      return;
    }
    const takeOverAmount = Math.max(0, Number(successorRequest.booking?.previousTotalAmount) || 0);
    const dialog: AssignedAssetJoinDialogState = {
      viewerUserId: activeUserId,
      cardId: resourceCard.id,
      type: sourceCard.type,
      sourceAssetId: sourceCard.id,
      mode: 'takeover',
      previousManagerUserId: previousManagerUserId.trim(),
      takeOverAmount,
      takeOverCurrency: successorRequest.booking?.currency?.trim() || sourceCard.pricing?.currency?.trim().toUpperCase() || 'USD',
      acceptedPolicyIds: AssetCardBuilder.initialAssetPolicyIds(sourceCard, successorRequest.booking?.acceptedPolicyIds),
      checkoutSessionId: null,
      paymentMethod: null,
      paymentStep: false,
      busy: false,
      error: null
    };
    this.resourcePopupStore.assignedAssetJoinDialogRef.set(dialog);
    void this.openAssignedAssetJoinCheckoutEditor(resourceCard, sourceCard, dialog, { loadDetail: false });
  }

  private async openAssignedAssetJoinCheckoutEditor(
    resourceCard: AppDTOs.SubEventResourceCardDTO,
    sourceCard: ResourceAssetDTO,
    dialog: AssignedAssetJoinDialogState,
    options: { loadDetail?: boolean } = {}
  ): Promise<void> {
    const context = this.resourcePopupStore.popupContextRef();
    if (
      !context
      || this.resourcePopupStore.assignedAssetJoinDialogRef()?.sourceAssetId !== sourceCard.id
    ) {
      return;
    }
    const runtimeRoute = this.assignedAssetRuntimeRouteState(
      context.subEvent.id,
      resourceCard,
      sourceCard
    );
    const ownerUserId = `${sourceCard.ownerUserId ?? ''}`.trim();
    const loadDetail = ownerUserId.length > 0 && options.loadDetail !== false;
    const generation = this.assetStore.openAssetEditorEdit({
      cardId: sourceCard.id,
      form: AssetCardBuilder.buildAssetFormFromCard(sourceCard),
      visibility: AssetCardBuilder.visibilityFromCard(sourceCard),
      loading: loadDetail,
      readOnly: true,
      parentZIndex: this.resourcePopupZIndex(),
      runtimeRoute: runtimeRoute ? { ...runtimeRoute, editable: false } : null,
      checkout: this.assignedAssetJoinCheckoutState(sourceCard, dialog, context)
    });
    await this.loadReadonlyAssetEditor(generation, sourceCard.id, loadDetail ? ownerUserId : '', loaded => {
      const current = this.resourcePopupStore.assignedAssetJoinDialogRef();
      if (current?.cardId !== dialog.cardId || current.busy) return;
      const next = {
        ...current,
        policySource: loaded,
        acceptedPolicyIds: AssetCardBuilder.initialAssetPolicyIds(loaded, current.acceptedPolicyIds)
      };
      this.resourcePopupStore.assignedAssetJoinDialogRef.set(next);
      this.syncAssignedAssetJoinCheckoutEditor(next);
    });
  }

  private assignedAssetJoinCheckoutState(
    sourceCard: ResourceAssetDTO,
    dialog: AssignedAssetJoinDialogState,
    context: ResourcePopupContext
  ): AssetEditorCheckoutState {
    const startAtIso = `${context.subEvent.startAt ?? ''}`.trim();
    const endAtIso = `${context.subEvent.endAt ?? ''}`.trim();
    const timeframe = ActivityResourceBuilder.assetRequestTimeframeLabel(startAtIso, endAtIso);
    const takeOver = dialog.mode === 'takeover';
    const pricing = takeOver
      ? this.takeOverPricing(dialog)
      : this.resolveAssignedAssetJoinPricing(sourceCard, context.subEvent, this.activeUser().id);
    const { shareAmount: checkoutAmount, currency: checkoutCurrency } = pricing;
    // The editor clones checkout data but retains its callbacks. Joining may
    // update the pending flag without replacing the open editor.
    const onClose = () => {
      if (this.assetStore.assetFormCheckout()?.onClose === onClose) this.closeAssignedAssetJoinDialog();
    };
    const current = () => this.resourcePopupStore.assignedAssetJoinDialogRef() === dialog;
    const hasError = !dialog.busy && Boolean(dialog.error);
    return {
      sourceId: sourceCard.id,
      mode: takeOver ? 'takeover' : 'join',
      phase: takeOver && dialog.paymentStep ? 'payment' : 'review',
      cancellationPolicy: sourceCard.pricing?.cancellationPolicy ?? null,
      title: takeOver ? `Take over ${sourceCard.title}` : `Join ${sourceCard.title}`,
      subtitle: this.popupSubtitle(),
      dateRange: {
        startAt: startAtIso,
        endAt: endAtIso,
        precision: 'minute'
      },
      dateRangeModel: {
        mode: 'range',
        precision: 'minute',
        valueFormat: 'iso-date-time',
        range: {
          start: { label: this.i18n.translate('asset.borrow.start') },
          end: { label: this.i18n.translate('asset.borrow.end') }
        }
      },
      availableQuantity: 1,
      pricingPreview: {
        rows: [{
          key: `assigned-asset-join:${sourceCard.id}`,
          label: takeOver
            ? 'ui.replacement.payment'
            : pricing.chargeType === 'per_attendee' ? 'ui.per.member.price' : 'event.resource.share.label',
          detail: timeframe,
          amount: checkoutAmount,
          currency: checkoutCurrency
        }],
        totalAmount: checkoutAmount,
        currency: checkoutCurrency
      },
      acceptedPolicyIds: [...dialog.acceptedPolicyIds],
      paymentMethod: dialog.paymentMethod ? { ...dialog.paymentMethod } : null,
      footerItems: this.assignedAssetJoinFooterItems(dialog, checkoutAmount, hasError),
      pendingFooterItemId: 'join-confirm',
      pendingFooterLabel: takeOver ? 'Taking over...' : 'Sending request...',
      busy: dialog.busy,
      error: dialog.error,
      onPolicyToggle: policyId => { if (current()) this.toggleAssignedAssetJoinPolicy(policyId); },
      onPaymentMethodChange: method => { if (current()) this.selectAssignedAssetTakeOverPaymentMethod(method); },
      onFooterItemSelect: (itemId, sourceEvent) => {
        if (!current()) return;
        if (itemId === 'join-cancel') {
          this.closeAssignedAssetJoinDialog(sourceEvent);
          return;
        }
        if (takeOver) {
          void this.confirmScopedAssetTakeOver(sourceCard, sourceEvent);
          return;
        }
        void this.confirmAssignedAssetJoin(sourceEvent);
      },
      onClose
    };
  }

  private syncAssignedAssetJoinCheckoutEditor(dialog: AssignedAssetJoinDialogState): void {
    const checkout = this.assetStore.assetFormCheckout();
    const context = this.resourcePopupStore.popupContextRef();
    if (
      (checkout?.mode !== 'join' && checkout?.mode !== 'takeover')
      || checkout.sourceId !== dialog.sourceAssetId
      || !context
    ) {
      return;
    }
    const sourceCard = this.resolveSubEventAssignedAssetCard(
      context.subEvent.id,
      dialog.type,
      dialog.sourceAssetId
    );
    if (!sourceCard) {
      return;
    }
    this.assetStore.setAssetEditorCheckoutState(
      this.assignedAssetJoinCheckoutState(sourceCard, dialog, context)
    );
  }

  private assignedAssetJoinFooterItems(
    dialog: AssignedAssetJoinDialogState,
    amount: number,
    hasError: boolean
  ): readonly import('@fssrepository/myscoutee-components').AppMenuItem<string>[] {
    const takeOver = dialog.mode === 'takeover';
    const paymentRequired = takeOver && amount > 0;
    const requiresPaymentMethod = paymentRequired && dialog.paymentStep && !this.cashOnly();
    return [
      {
        id: 'join-cancel',
        label: this.i18n.translate('cancel'),
        layout: 'action',
        palette: takeOver ? 'danger' : 'neutral',
        disabled: dialog.busy
      },
      {
        id: 'join-confirm',
        label: dialog.busy
          ? (takeOver ? 'taking.over' : 'asset.borrow.sending.request')
          : takeOver
            ? paymentRequired
              ? dialog.paymentStep ? (this.cashOnly() ? 'Confirm payment' : 'Pay and take over') : 'checkout.payment.continue.action'
              : 'take.over'
            : 'asset.join.request.submit.action',
        layout: 'action',
        palette: hasError ? 'danger' : takeOver && dialog.paymentStep ? 'success' : 'blue',
        disabled: !this.canSubmitAssignedAssetJoin()
          || (requiresPaymentMethod && !dialog.paymentMethod),
        progress: dialog.busy || hasError
          ? {
              state: dialog.busy ? 'loading' : 'error',
              shape: 'button'
            }
          : null
      }
    ];
  }

  private selectAssignedAssetTakeOverPaymentMethod(paymentMethod: AppDTOs.SavedPaymentMethodDto): void {
    const dialog = this.resourcePopupStore.assignedAssetJoinDialogRef();
    if (!dialog || dialog.mode !== 'takeover' || dialog.busy) {
      return;
    }
    const nextDialog: AssignedAssetJoinDialogState = {
      ...dialog,
      paymentMethod: { ...paymentMethod },
      checkoutSessionId: null,
      error: null
    };
    this.resourcePopupStore.assignedAssetJoinDialogRef.set(nextDialog);
    this.syncAssignedAssetJoinCheckoutEditor(nextDialog);
  }

  private restoreAssignedAssetJoinAfterFailure(dialog: AssignedAssetJoinDialogState): void {
    this.assetStore.setAssetEditorCheckoutPending(false);
    this.resourcePopupStore.assignedAssetJoinDialogRef.set(dialog);
    this.syncAssignedAssetJoinCheckoutEditor(dialog);
  }

  leave(card: AppDTOs.SubEventResourceCardDTO, event: Event): void {
    event.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    if (
      !context
      || !card.sourceAssetId
      || (card.type !== AppConstants.ASSET_TYPE_TRANSPORT && card.type !== AppConstants.ASSET_TYPE_ACCOMMODATION)
    ) {
      return;
    }
    const sourceCard = this.resolveSubEventAssignedAssetCard(context.subEvent.id, card.type, card.sourceAssetId);
    if (!sourceCard) {
      return;
    }
    const viewer = this.activeUser().id.trim();
    const version = this.subEventResourceOpenVersion;
    const currentRequest = this.findAssignedAssetJoinRequest(sourceCard, context.subEvent.id, viewer);
    const syncedStatus = this.assignedAssetMemberStatusChange(sourceCard.id, context)?.status ?? null;
    if (!currentRequest && syncedStatus !== 'accepted' && syncedStatus !== 'pending') {
      return;
    }
    const isPending = syncedStatus === 'pending' || (!syncedStatus && currentRequest?.status === 'pending');
    this.dialogStore.open({
      title: this.i18n.translate('confirmation.leave.named.asset').replace('{name}', sourceCard.title),
      message: isPending
        ? 'asset.request.withdraw.confirmation.description'
        : 'asset.member.leave.confirmation.description',
      cancelLabel: 'cancel',
      confirmLabel: 'leave.resource',
      busyConfirmLabel: 'Leaving...',
      confirmTone: 'danger',
      failureMessage: 'asset.member.leave.error',
      onConfirm: () => this.confirmAssignedAssetLeave(sourceCard, context, version, viewer)
    });
  }

  private async confirmAssignedAssetLeave(
    source: ResourceAssetDTO,
    context: ResourcePopupContext,
    version: number,
    activeUserId: string
  ): Promise<void> {
    if (!activeUserId || !this.isCurrentResourceView(version, activeUserId)) {
      throw new Error('Unable to resolve the active member.');
    }
    const dialog = this.resourcePopupStore.assignedAssetJoinDialogRef();
    const change = await this.assetsService.applyMemberStatusChange({
      assetId: source.id,
      eventId: context.ownerId,
      subEventId: context.subEvent.id,
      actorUserId: activeUserId,
      action: 'leave'
    });
    if (!change || change.status !== 'deleted') {
      throw new Error('The asset membership was not removed.');
    }
    if (!this.isCurrentResourceView(version, activeUserId)) return;
    this.applyAssignedAssetMemberStatusChange(source.type, change);
    if (dialog?.sourceAssetId === source.id && this.resourcePopupStore.assignedAssetJoinDialogRef() === dialog) {
      this.closeAssignedAssetJoinDialog();
    }
  }

  closeAssignedAssetJoinDialog(event?: Event): void {
    event?.stopPropagation();
    const dialog = this.resourcePopupStore.assignedAssetJoinDialogRef();
    this.resourcePopupStore.assignedAssetJoinDialogRef.set(null);
    this.assetStore.setAssetEditorCheckoutPending(false);
    const checkout = this.assetStore.assetFormCheckout();
    if ((checkout?.mode === 'join' || checkout?.mode === 'takeover')
      && (!dialog || checkout.sourceId === dialog.sourceAssetId)) {
      this.assetStore.closeAssetEditor();
    }
  }

  toggleAssignedAssetJoinPolicy(policyId: string): void {
    const dialog = this.resourcePopupStore.assignedAssetJoinDialogRef();
    if (!dialog || dialog.busy) {
      return;
    }
    const context = this.resourcePopupStore.popupContextRef();
    const sourceCard = context
      ? this.resolveSubEventAssignedAssetCard(context.subEvent.id, dialog.type, dialog.sourceAssetId)
      : null;
    if (!sourceCard) return;
    const acceptedPolicyIds = AssetCardBuilder.toggleOptionalAssetPolicy(
      dialog.policySource ?? sourceCard, policyId, dialog.acceptedPolicyIds
    );
    if (!acceptedPolicyIds) return;
    const nextDialog: AssignedAssetJoinDialogState = {
      ...dialog,
      acceptedPolicyIds,
      error: null
    };
    this.resourcePopupStore.assignedAssetJoinDialogRef.set(nextDialog);
    this.syncAssignedAssetJoinCheckoutEditor(nextDialog);
  }

  canSubmitAssignedAssetJoin(): boolean {
    const dialog = this.resourcePopupStore.assignedAssetJoinDialogRef();
    const context = this.resourcePopupStore.popupContextRef();
    if (!dialog || !context || dialog.busy || dialog.viewerUserId !== this.activeUser().id) {
      return false;
    }
    const sourceCard = this.resolveSubEventAssignedAssetCard(context.subEvent.id, dialog.type, dialog.sourceAssetId);
    if (!sourceCard) {
      return false;
    }
    return AssetCardBuilder.hasRequiredAssetPolicies(dialog.policySource ?? sourceCard, dialog.acceptedPolicyIds);
  }

  async confirmAssignedAssetJoin(event?: Event): Promise<void> {
    event?.stopPropagation();
    const dialog = this.resourcePopupStore.assignedAssetJoinDialogRef();
    const context = this.resourcePopupStore.popupContextRef();
    if (!dialog || !context) {
      return;
    }
    const sourceCard = this.resolveSubEventAssignedAssetCard(context.subEvent.id, dialog.type, dialog.sourceAssetId);
    if (!sourceCard) {
      const nextDialog: AssignedAssetJoinDialogState = {
        ...dialog,
        busy: false,
        error: 'This asset is no longer available in the resource popup.'
      };
      this.resourcePopupStore.assignedAssetJoinDialogRef.set(nextDialog);
      this.syncAssignedAssetJoinCheckoutEditor(nextDialog);
      return;
    }
    if (!this.canSubmitAssignedAssetJoin()) {
      return;
    }
    const activeUser = this.activeUser();
    const pricing = this.resolveAssignedAssetJoinPricing(sourceCard, context.subEvent, activeUser.id);
    const validPolicyIds = new Set(AssetCardBuilder.activeAssetPolicies(dialog.policySource ?? sourceCard)
      .map(policy => policy.id?.trim()));
    const acceptedPolicyIds = [...new Set(dialog.acceptedPolicyIds.map(item => item.trim()).filter(Boolean))]
      .filter(item => validPolicyIds.has(item));
    const existingRequest = this.findAssignedAssetJoinRequest(sourceCard, context.subEvent.id, activeUser.id);
    const nextRequest: AppDTOs.AssetMemberRequestDTO = {
      id: existingRequest?.id ?? `borrow:${activeUser.id}:${sourceCard.id}:${context.subEvent.id}`,
      userId: activeUser.id,
      name: activeUser.name,
      initials: activeUser.initials,
      gender: activeUser.gender,
      status: 'pending',
      note: 'Join request from sub-event assets.',
      requestKind: 'borrow',
      requestedAtIso: existingRequest?.requestedAtIso ?? new Date().toISOString(),
      booking: {
        ...ActivityResourceBuilder.stageBooking(context.subEvent, context),
        quantity: 1,
        totalAmount: pricing.shareAmount,
        currency: pricing.currency,
        acceptedPolicyIds: [...acceptedPolicyIds],
        paymentSessionId: null,
        inventoryApplied: null
      }
    };
    const busyDialog: AssignedAssetJoinDialogState = {
      ...dialog,
      acceptedPolicyIds,
      busy: true,
      error: null
    };
    this.resourcePopupStore.assignedAssetJoinDialogRef.set(busyDialog);
    this.assetStore.setAssetEditorCheckoutPending(true);
    try {
      const change = await this.assetsService.applyMemberStatusChange({
        assetId: sourceCard.id,
        eventId: context.ownerId,
        subEventId: context.subEvent.id,
        actorUserId: activeUser.id,
        action: 'join',
        request: nextRequest
      });
      if (!change || (change.status !== 'pending' && change.status !== 'accepted')) {
        throw new Error('The asset join request was not saved.');
      }
      this.applyAssignedAssetMemberStatusChange(sourceCard.type, change);
      if (this.resourcePopupStore.assignedAssetJoinDialogRef() === busyDialog) {
        this.closeAssignedAssetJoinDialog();
      }
    } catch {
      if (this.resourcePopupStore.assignedAssetJoinDialogRef() !== busyDialog) {
        return;
      }
      const nextDialog: AssignedAssetJoinDialogState = {
        ...dialog,
        acceptedPolicyIds,
        busy: false,
        error: 'Unable to save the join request.'
      };
      this.restoreAssignedAssetJoinAfterFailure(nextDialog);
    }
  }

  private async confirmScopedAssetTakeOver(
    sourceCard: ResourceAssetDTO,
    event?: Event
  ): Promise<void> {
    event?.stopPropagation();
    const dialog = this.resourcePopupStore.assignedAssetJoinDialogRef();
    const context = this.resourcePopupStore.popupContextRef();
    if (!dialog || dialog.mode !== 'takeover' || !context || dialog.busy || dialog.sourceAssetId !== sourceCard.id) {
      return;
    }
    const activeUser = this.activeUser();
    const previousManagerUserId = `${dialog.previousManagerUserId ?? ''}`.trim();
    const amount = Math.max(0, Number(dialog.takeOverAmount) || 0);
    const onlinePayment = amount > 0 && !this.cashOnly();
    if (!previousManagerUserId
      || !this.canSubmitAssignedAssetJoin()
      || (onlinePayment && dialog.paymentStep && !dialog.paymentMethod)) {
      return;
    }

    const version = this.subEventResourceOpenVersion;
    const checkoutRequest = amount > 0
      ? this.scopedAssetTakeOverCheckoutRequest(sourceCard, dialog, context, activeUser.id)
      : null;
    const busyDialog: AssignedAssetJoinDialogState = { ...dialog, busy: true, error: null };
    this.resourcePopupStore.assignedAssetJoinDialogRef.set(busyDialog);
    this.syncAssignedAssetJoinCheckoutEditor(busyDialog);
    const isCurrent = () => this.resourcePopupStore.assignedAssetJoinDialogRef() === busyDialog
      && this.isCurrentResourceView(version, activeUser.id);
    if (amount > 0 && !dialog.paymentStep) {
      try {
        await this.eventsService.saveCheckoutBasket(checkoutRequest!);
        if (!isCurrent()) return;
        const paymentDialog: AssignedAssetJoinDialogState = {
          ...busyDialog,
          paymentStep: true,
          busy: false,
          error: null
        };
        this.resourcePopupStore.assignedAssetJoinDialogRef.set(paymentDialog);
        this.syncAssignedAssetJoinCheckoutEditor(paymentDialog);
      } catch (error) {
        if (!isCurrent()) {
          return;
        }
        this.restoreAssignedAssetJoinAfterFailure({
          ...dialog,
          busy: false,
          error: this.checkoutErrorMessage(error, 'Unable to prepare the replacement payment.')
        });
      }
      return;
    }

    const providerWindow = onlinePayment ? this.paymentAuthorization.openProviderWindow() : null;
    let checkoutSessionId: string | null = null;
    try {
      if (onlinePayment) {
        const session = await this.eventsService.authorizeCheckout(checkoutRequest!);
        if (!session?.id) {
          throw new Error('Unable to authorize the replacement payment.');
        }
        if (!isCurrent()) return;
        checkoutSessionId = session.id;
        await this.paymentAuthorization.completeCustomerAction(
          session,
          activeUser.id,
          sourceCard.id,
          providerWindow
        );
        if (!isCurrent()) return;
      }
      const change = await this.assetsService.applyMemberStatusChange({
        assetId: sourceCard.id,
        eventId: context.ownerId,
        subEventId: context.subEvent.id,
        actorUserId: activeUser.id,
        action: 'take-over',
        paymentSessionId: checkoutSessionId,
        previousManagerUserId,
        acceptedPolicyIds: [...dialog.acceptedPolicyIds]
      });
      if (!change || change.status !== 'accepted') {
        throw new Error('The Asset responsibility was not transferred.');
      }
      if (checkoutRequest) {
        await this.resourcePopupStore.reportAssetCheckout(
          this.eventsService, checkoutRequest, onlinePayment, checkoutSessionId, 'succeeded'
        );
      }
      if (!this.isCurrentResourceView(version, activeUser.id)) return;
      this.applyAssignedAssetMemberStatusChange(sourceCard.type, change);
      if (change.paymentTotals) {
        this.userProfileStore.patchActiveUserProfile({
          paymentTotals: {
            outgoing: { ...change.paymentTotals.outgoing },
            incoming: { ...change.paymentTotals.incoming },
            all: { ...change.paymentTotals.all }
          }
        });
      }
      if (this.resourcePopupStore.assignedAssetJoinDialogRef() === busyDialog) {
        this.closeAssignedAssetJoinDialog();
      }
      this.hydratePopupResourceState(context);
    } catch (error) {
      if (checkoutRequest) {
        void this.resourcePopupStore.reportAssetCheckout(
          this.eventsService, checkoutRequest, onlinePayment, checkoutSessionId, 'failed'
        );
      }
      if (!isCurrent()) {
        return;
      }
      this.restoreAssignedAssetJoinAfterFailure({
        ...dialog,
        checkoutSessionId,
        paymentStep: amount > 0,
        busy: false,
        error: this.checkoutErrorMessage(error, 'Unable to take over this Asset.')
      });
    } finally {
      this.paymentAuthorization.closeProviderWindow(providerWindow);
    }
  }

  private takeOverPricing(dialog: AssignedAssetJoinDialogState) {
    return {
      shareAmount: Math.max(0, Number(dialog.takeOverAmount) || 0),
      currency: dialog.takeOverCurrency || 'USD',
      chargeType: null
    };
  }

  private scopedAssetTakeOverCheckoutRequest(
    sourceCard: ResourceAssetDTO,
    dialog: AssignedAssetJoinDialogState,
    context: ResourcePopupContext,
    activeUserId: string
  ): ActivityContracts.EventCheckoutRequest {
    const { shareAmount: amount, currency } = this.takeOverPricing(dialog);
    const timeframe = ActivityResourceBuilder.assetRequestTimeframeLabel(
      `${context.subEvent.startAt ?? ''}`.trim(),
      `${context.subEvent.endAt ?? ''}`.trim()
    );
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + (10 * 60 * 1000)).toISOString();
    const lineItem: ActivityContracts.EventCheckoutLineItem = {
      id: `resource-takeover:${sourceCard.id}`,
      kind: 'resource',
      label: sourceCard.title,
      detail: timeframe || 'Asset responsibility takeover',
      amount,
      currency
    };
    const pricingSummaryRows: ActivityContracts.EventCheckoutPricingSummaryRow[] = [{
      key: `asset-takeover:${sourceCard.id}`,
      label: 'ui.replacement.payment',
      detail: timeframe || null,
      amount,
      currency,
      multiplier: 1
    }];
    return {
      userId: activeUserId,
      sourceId: sourceCard.id,
      slotSourceId: null,
      optionalSubEventIds: [],
      assetSelections: [{
        subEventId: context.subEvent.id,
        resourceType: sourceCard.type
      }],
      acceptedPolicyIds: [...dialog.acceptedPolicyIds],
      appliedPromoCodes: [],
      basketItems: [{
        id: `resource-takeover:${sourceCard.id}:${context.subEvent.id}`,
        kind: 'resource',
        sourceId: sourceCard.id,
        slotSourceId: null,
        subEventId: context.subEvent.id,
        resourceType: sourceCard.type,
        label: sourceCard.title,
        detail: lineItem.detail,
        amount,
        currency,
        quantity: 1,
        status: 'confirmed',
        resultState: 'pending',
        pricingSummaryRows,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
        expiresAtIso
      }],
      pricingSummaryRows,
      checkoutState: 'confirmed',
      lineItems: [lineItem],
      totalAmount: amount,
      currency,
      paymentMethodId: this.cashOnly() ? null : dialog.paymentMethod?.id ?? null
    };
  }

  private cashOnly(): boolean {
    return !`${this.deploymentConfiguration.paymentProviderId() ?? ''}`.trim();
  }

  private checkoutErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof Error && error.message.trim()) {
      return error.message.trim();
    }
    return fallback;
  }

  private resolveViewableCarRoutes(
    settingsRoutes: string[] | undefined,
    cardRoutes: string[] | undefined,
    sourceRoutes: string[] | undefined
  ): string[] {
    const stops = (values: string[] | undefined) => {
      const routes = ActivityResourceBuilder.normalizeAssetRoutes(AppConstants.ASSET_TYPE_TRANSPORT, values);
      return routes[0] ? routes : null;
    };
    return stops(settingsRoutes) ?? stops(cardRoutes) ?? stops(sourceRoutes) ?? [];
  }

  private assignedRuntimeQuantityMax(card: ResourceAssetDTO): number {
    return Math.max(1, AssetCardBuilder.storedQuantityValue(card));
  }

  private assignedRuntimeQuantityBounds(
    card: ResourceAssetDTO,
    subEventId: string,
    settings: AppDTOs.SubEventAssignedAssetSettingsDTO | null | undefined,
    requestId?: string | null
  ): {
    quantityMax: number;
    reservedQuantity: number;
    reservation: AppDTOs.AssetMemberRequestDTO | null;
  } {
    const remainingQuantity = Math.max(0, AssetCardBuilder.storedQuantityValue(card));
    const reservation = this.assignedAssetReservationRequest(
      card,
      subEventId,
      settings?.addedByUserId,
      requestId
    );
    const reservedQuantity = reservation
      ? AssetCardBuilder.positiveQuantity(reservation.booking?.quantity, settings?.quantity)
      : 0;
    const legacyReservedInventoryQuantity = reservation?.booking?.inventoryApplied === true
      ? reservedQuantity
      : 0;
    const totalQuantity = Math.max(0, remainingQuantity + legacyReservedInventoryQuantity);
    const overlappingReservedQuantity = reservation
      ? card.requests.reduce((sum, request) => {
          if (request.id === reservation.id || !this.isAvailabilityReservation(request)
            || request.booking?.inventoryApplied === true
            || !this.assignedAssetRequestWindowsOverlap(reservation, request)) return sum;
          return sum + AssetCardBuilder.positiveQuantity(request.booking?.quantity);
        }, 0)
      : 0;
    return {
      quantityMax: Math.max(1, totalQuantity - overlappingReservedQuantity),
      reservedQuantity,
      reservation
    };
  }

  private isAvailabilityReservation(request: AppDTOs.AssetMemberRequestDTO): boolean {
    return request.status === 'accepted'
      || request.requestKind === 'manual'
      || (request.status === 'pending' && request.requestKind === 'borrow');
  }

  private assignedAssetRequestWindowsOverlap(
    left: AppDTOs.AssetMemberRequestDTO,
    right: AppDTOs.AssetMemberRequestDTO
  ): boolean {
    const leftStart = UiDateUtils.isoLocalDateTimeToDate(`${left.booking?.startAtIso ?? ''}`.trim());
    const leftEnd = UiDateUtils.isoLocalDateTimeToDate(`${left.booking?.endAtIso ?? ''}`.trim());
    const rightStart = UiDateUtils.isoLocalDateTimeToDate(`${right.booking?.startAtIso ?? ''}`.trim());
    const rightEnd = UiDateUtils.isoLocalDateTimeToDate(`${right.booking?.endAtIso ?? ''}`.trim());
    if (leftStart && leftEnd && rightStart && rightEnd) {
      return leftStart.getTime() < rightEnd.getTime() && rightStart.getTime() < leftEnd.getTime();
    }
    return `${left.booking?.eventId ?? ''}`.trim() === `${right.booking?.eventId ?? ''}`.trim()
      && `${left.booking?.subEventId ?? ''}`.trim() === `${right.booking?.subEventId ?? ''}`.trim();
  }

  private assignedAssetReservationRequest(
    card: ResourceAssetDTO,
    subEventId: string,
    assignedByUserId?: string | null,
    requestId?: string | null
  ): AppDTOs.AssetMemberRequestDTO | null {
    const id = requestId?.trim();
    if (id) return this.scopedRequestById(card, subEventId, id);
    const index = this.groupedRequests(card, subEventId);
    const userId = assignedByUserId?.trim();
    return (userId && index.byUser.get(userId)?.reservation) || index.fallback;
  }

  private assignedRuntimeQuantityDescription(
    quantityMax: number,
    quantity: number,
    _card?: ResourceAssetDTO | null,
    _reservation?: AppDTOs.AssetMemberRequestDTO | null
  ): string {
    return this.i18n.translateParams('asset.assignment.available', {
      count: Math.max(0, Math.trunc(quantityMax) - Math.max(1, Math.trunc(quantity)))
    });
  }

  private assignedAssetOccupancyCapacityTotal(
    card: ResourceAssetDTO,
    settings: AppDTOs.SubEventAssignedAssetSettingsDTO | null | undefined
  ): number {
    const capacity = Math.max(0, Math.trunc(Number(card.capacityTotal) || 0));
    return capacity * AssetCardBuilder.positiveQuantity(settings?.quantity);
  }

  private async saveAssignedAssetRuntimeAssignment(
    version: number,
    viewer: string,
    subEventId: string,
    type: AppConstants.AssetType,
    assetId: string,
    state: { quantity: number; routeEnabled: boolean; routes: readonly string[] }
  ): Promise<{ quantity: number; routeEnabled: boolean; routes: string[] }> {
    const context = this.resourcePopupStore.popupContextRef();
    const normalizedSubEventId = subEventId.trim();
    const normalizedAssetId = assetId.trim();
    if (!this.isCurrentResourceView(version, viewer) || !context || context.viewOnly
      || context.subEvent.id !== normalizedSubEventId || !normalizedAssetId) {
      throw new Error('Unable to save route changes.');
    }
    const source = this.resolveSubEventAssignedAssetCard(normalizedSubEventId, type, normalizedAssetId);
    if (!source) throw new Error('Unable to save route changes.');
    const nextState = this.buildPopupResourceState(context, source);
    const nextSettings = nextState?.assetSettingsByType[type];
    const current = nextSettings?.[normalizedAssetId];
    // The editor can outlive an assignment even when the stage and viewer stay the same.
    if (!nextState || !nextSettings || !current) throw new Error('Unable to save route changes.');
    const { quantityMax, reservedQuantity } = this.assignedRuntimeQuantityBounds(source, normalizedSubEventId, current);
    const quantity = AssetCardBuilder.runtimeQuantity(state.quantity, quantityMax, reservedQuantity);
    const normalizedRoutes = type === AppConstants.ASSET_TYPE_TRANSPORT
      ? ActivityResourceBuilder.normalizeAssetRoutes(type, state.routes) : [];
    nextSettings[normalizedAssetId] = {
      ...current,
      quantity,
      routeEnabled: type === AppConstants.ASSET_TYPE_TRANSPORT && state.routeEnabled === true,
      routes: normalizedRoutes
    };

    const savedState = await this.activityResourcesService.replaceSubEventResourceState(nextState);
    if (!savedState || !this.matchesResourceScope(savedState, context, nextState.assetOwnerUserId)) {
      throw new Error('Unable to save route changes.');
    }
    if (this.isCurrentResourceView(version, viewer)) {
      this.resourcePopupStore.applyPersistedPopupState(savedState, 'resource');
      this.syncPopupSubEventMetrics({
        persistAssetRequests: true,
        persistedState: savedState,
        assignmentQuantityUpdates: [{
          assetId: normalizedAssetId,
          type,
          subEventId: normalizedSubEventId,
          quantity
        }]
      });
    }
    const savedSettings = savedState.assetSettingsByType[type]?.[normalizedAssetId] ?? null;
    return {
      quantity: AssetCardBuilder.runtimeQuantity(savedSettings?.quantity ?? quantity, quantityMax),
      routeEnabled: type === AppConstants.ASSET_TYPE_TRANSPORT && (savedSettings?.routeEnabled ?? state.routeEnabled === true),
      routes: type === AppConstants.ASSET_TYPE_TRANSPORT
        ? ActivityResourceBuilder.normalizeAssetRoutes(type, savedSettings?.routes ?? normalizedRoutes)
        : []
    };
  }

  private assignedBorrowTotalQuantity(
    card: ResourceAssetDTO,
    reservation: AppDTOs.AssetMemberRequestDTO
  ): number {
    const remainingQuantity = Math.max(0, AssetCardBuilder.storedQuantityValue(card));
    const reservedQuantity = reservation.booking?.inventoryApplied === true
      ? AssetCardBuilder.positiveQuantity(reservation.booking.quantity)
      : 0;
    return Math.max(1, remainingQuantity + reservedQuantity);
  }

  requestDeleteResourceCard(card: AppDTOs.SubEventResourceCardDTO, event: Event): void {
    event.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    if (
      !context
      || !card.sourceAssetId
      || !this.isAssignableAssetType(card.type)
    ) {
      return;
    }
    const sourceCard = this.resolveSubEventAssignedAssetCard(
      context.subEvent.id,
      card.type,
      card.sourceAssetId
    );
    if (!sourceCard || !this.canRemoveAssignedAsset(context.subEvent.id, sourceCard, card.sourceAssetId)) {
      return;
    }
    const pending: AppDTOs.ActivitySubEventAssetRemovalRequestDTO = {
      ownerId: context.ownerId,
      subEventId: context.subEvent.id,
      userId: this.activeUser().id,
      assetId: card.sourceAssetId,
      assetOwnerUserId: `${sourceCard.ownerUserId ?? card.assetOwnerUserId ?? ''}`.trim()
    };
    const version = this.subEventResourceOpenVersion;
    this.dialogStore.open({
      title: this.i18n.translate('confirmation.remove.named.asset').replace('{name}', card.title),
      message: 'event.asset.remove.confirmation.title',
      cancelLabel: 'cancel',
      confirmLabel: 'remove',
      busyConfirmLabel: 'removing',
      confirmTone: 'danger',
      failureMessage: 'event.asset.remove.error',
      onConfirm: () => this.removeResourceAssignment(pending, version)
    });
  }

  private canRemoveAssignedAsset(
    subEventId: string,
    sourceCard: ResourceAssetDTO,
    assetId: string
  ): boolean {
    const activeUserId = this.activeUser().id.trim();
    const managerUserId = this.assignedAssetManagerUserId(subEventId, sourceCard.type, assetId);
    return activeUserId.length > 0 && managerUserId === activeUserId;
  }

  private async removeResourceAssignment(pending: AppDTOs.ActivitySubEventAssetRemovalRequestDTO, version: number): Promise<void> {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context || context.viewOnly || !pending.ownerId || !pending.subEventId || !pending.assetOwnerUserId
      || pending.ownerId !== context.ownerId || pending.subEventId !== context.subEvent.id
      || !this.isCurrentResourceView(version, pending.userId)) {
      throw new Error('Unable to remove assignment.');
    }
    const savedState = await this.activityResourcesService.removeSubEventResourceAssignment(pending);
    if (!this.isCurrentResourceView(version, pending.userId)) {
      return;
    }
    if (!savedState || savedState.ownerId !== pending.ownerId || savedState.subEventId !== pending.subEventId
      || !savedState.assetOwnerUserId) {
      throw new Error('Unable to remove assignment.');
    }
    this.resourcePopupStore.applyPersistedPopupState(savedState, 'resource');
    this.assetStore.retireScopedAssetRequests(pending.assetId, savedState.ownerId, savedState.subEventId);
    this.syncPopupSubEventMetrics({ persistAssetRequests: false, persistedState: savedState });
  }

  private isAssignableAssetType(type: AppConstants.SubEventResourceFilter): type is AppConstants.AssetType {
    return AppConstants.isAssetType(type);
  }

  openAssignPopup(event?: Event): void {
    event?.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    if (!context || context.viewOnly) {
      return;
    }
    this.resourcePopupStore.pendingAssignSaveRef.set(null);
    const type = this.resourcePopupStore.resourceFilterRef();
    this.resourcePopupStore.assignContextRef.set({ subEventId: context.subEvent.id, type });
    this.resourcePopupStore.selectedAssignAssetIdsRef.set([...this.resolveSubEventAssignedAssetIds(context.subEvent.id, type)]);
    this.assetStore.openAssetPopup(type);
    this.assetPopupStore.primaryVisibleRef.set(true);
    this.assetPopupStore.stackedVisibleRef.set(false);
    this.assetPopupStore.basketVisibleRef.set(true);
  }

  openExplorePopup(event?: Event): void {
    event?.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    if (!context || context.viewOnly) {
      return;
    }
    this.showExplorePopup(context);
  }

  private resourceFilterCounts(): Record<AppConstants.AssetType, number> {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return {
        [AppConstants.ASSET_TYPE_TRANSPORT]: 0,
        [AppConstants.ASSET_TYPE_ACCOMMODATION]: 0,
        [AppConstants.ASSET_TYPE_SUPPLIES]: 0
      };
    }
    return {
      [AppConstants.ASSET_TYPE_TRANSPORT]: this.subEventAssetCapacityMetrics(context.subEvent, AppConstants.ASSET_TYPE_TRANSPORT, { normalizeStore: false }).pending,
      [AppConstants.ASSET_TYPE_ACCOMMODATION]: this.subEventAssetCapacityMetrics(context.subEvent, AppConstants.ASSET_TYPE_ACCOMMODATION, { normalizeStore: false }).pending,
      [AppConstants.ASSET_TYPE_SUPPLIES]: this.subEventAssetCapacityMetrics(context.subEvent, AppConstants.ASSET_TYPE_SUPPLIES, { normalizeStore: false }).pending
    };
  }

  private resolveStageAssignments(
    subEventId: string,
    type: AppConstants.AssetType,
    options: {
      normalizeStore?: boolean;
      onResolved?: (asset: ResourceAssetDTO, source: ResourceAssetDTO, settings: AppDTOs.SubEventAssignedAssetSettingsDTO) => void;
    } = {}
  ) {
    const key = this.resourcePopupStore.assetAssignmentKey(subEventId, type);
    const existing = this.resourcePopupStore.assignedAssetSettingsByKey[key] ?? {};
    const settings: Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> = {};
    const activeUserId = this.activeUser().id;
    const ids = this.resourcePopupStore.resolveAssignedAssetIds(subEventId, type, this.assetStore, {
      normalizeStore: options.normalizeStore,
      onResolved: (id, asset) => {
        // Stage settings prefer the scoped snapshot even if this asset is also owned.
        const source = this.resourcePopupStore.visibleFallbackCard(type, id)
          ?? this.resourcePopupStore.contextFallbackCard(subEventId, type, id)
          ?? asset;
        settings[id] = AssetCardBuilder.assignedAssetSettings(source, existing[id], activeUserId);
        options.onResolved?.(asset, source, settings[id]);
      }
    });
    if (options.normalizeStore !== false) this.resourcePopupStore.assignedAssetSettingsByKey[key] = settings;
    return { ids, settings };
  }

  private resolveSubEventAssignedAssetIds(
    subEventId: string,
    type: AppConstants.AssetType,
    options: { normalizeStore?: boolean } = {}
  ): string[] {
    return this.resourcePopupStore.resolveAssignedAssetIds(subEventId, type, this.assetStore, options);
  }

  private resolveSubEventAssignedAssetCard(
    subEventId: string,
    type: AppConstants.AssetType,
    assetId: string
  ): ResourceAssetDTO | null {
    return this.resourcePopupStore.visibleFallbackCard(type, assetId)
      ?? this.resourcePopupStore.contextFallbackCard(subEventId, type, assetId)
      ?? this.assetStore.findAsset(assetId, type);
  }

  private seedAssignmentsFromRequest(
    subEventId: string,
    assetAssignmentIds: Partial<Record<AppConstants.AssetType, string[]>> | undefined,
    fallbackCardsByType: Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>>
  ): void {
    if (!subEventId || !assetAssignmentIds) {
      return;
    }
    for (const type of AppConstants.ASSET_TYPES) {
      const raw = assetAssignmentIds[type];
      if (!Array.isArray(raw)) {
        continue;
      }
      const fallback = new Set((fallbackCardsByType[type] ?? []).map(card => card.id));
      const normalized = [...new Set(raw)].filter(id => typeof id === 'string'
        && (fallback.has(id) || this.assetStore.hasAsset(id, type)));
      this.resourcePopupStore.assignedAssetIdsByKey[ActivityResourceBuilder.subEventAssetAssignmentKey(subEventId, type)] = [...normalized];
    }
  }

  private readonly resourceTotals = new WeakMap<readonly AppDTOs.SubEventResourceCardDTO[], {
    members: ReturnType<ActivityStore['memberChanges']>;
    totals: { joined: number; capacityMin: number; capacityMax: number; pending: number };
  }>();

  private subEventAssetCapacityMetrics(
    subEvent: ContractTypes.SubEventDTO,
    type: AppConstants.AssetType,
    options: { normalizeStore?: boolean } = {}
  ): { joined: number; capacityMin: number; capacityMax: number; pending: number } {
    const context = this.resourcePopupStore.popupContextRef();
    const resources = context?.subEvent.id === subEvent.id ? this.resourcesByType[type]() : null;
    if (resources?.cards.length) {
      const { cards: visibleCards, byAssetId } = resources;
      const members = this.activityStore.memberChanges();
      const cached = this.resourceTotals.get(visibleCards);
      if (cached && cached.members.revision >= members.since) {
        if (cached.members.revision === members.revision) return cached.totals;
        const card = byAssetId.get(members.id);
        const previous = cached.members;
        cached.members = members;
        if (card && !card.sourceRequestId && type !== AppConstants.ASSET_TYPE_SUPPLIES) {
          const before = this.assignedAssetMembersSync(members.id, context, previous.byOwner);
          const after = this.assignedAssetMembersSync(members.id, context, members.byOwner);
          cached.totals = {
            ...cached.totals,
            joined: cached.totals.joined + (after?.acceptedMembers ?? card.accepted) - (before?.acceptedMembers ?? card.accepted),
            pending: cached.totals.pending + (after?.pendingMembers ?? card.pending) - (before?.pendingMembers ?? card.pending)
          };
        }
        return cached.totals;
      }
      // A replacement snapshot or changes to several owners need a fresh aggregate.
      let fallback: Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> | undefined;
      const totals = { joined: 0, pending: 0, capacityMin: 0, capacityMax: 0 };
      visibleCards.forEach(card => {
        const id = card.sourceAssetId;
        const settings = this.resourcePopupStore.visibleAssignmentSettings(subEvent.id, type, id, card.assetOwnerUserId)
          ?? (fallback ??= this.resolveStageAssignments(subEvent.id, type).settings)[id];
        totals.capacityMin += Math.max(0, Math.trunc(Number(settings?.capacityMin) || 0));
        totals.capacityMax += Math.max(0, Math.trunc(Number(card.capacityTotal) || 0));
        const sync = type === AppConstants.ASSET_TYPE_SUPPLIES || card.sourceRequestId
          ? null
          : this.assignedAssetMembersSync(id, context, members.byOwner);
        totals.joined += sync?.acceptedMembers ?? card.accepted;
        totals.pending += sync?.pendingMembers ?? card.pending;
      });
      this.resourceTotals.set(visibleCards, { members, totals });
      return totals;
    }

    const totals = { joined: 0, pending: 0, capacityMin: 0, capacityMax: 0 };
    const supplies = type === AppConstants.ASSET_TYPE_SUPPLIES;
    this.resolveStageAssignments(subEvent.id, type, {
      ...options,
      onResolved: (_asset, card, assignment) => {
        totals.capacityMax += assignment.capacityMax;
        totals.capacityMin += assignment.capacityMin;
        const sync = supplies ? null : this.assignedAssetMembersSync(card.id);
        if (sync) {
          totals.joined += sync.acceptedMembers;
          totals.pending += sync.pendingMembers;
          return;
        }
        const counts = this.assetMemberCounts(card, subEvent.id, assignment.addedByUserId);
        totals.pending += counts.pending;
        totals.joined += supplies ? this.resourcePopupStore.supplyProvidedCount(subEvent.id, card.id) : counts.accepted;
      }
    });
    return totals;
  }

  private syncPopupSubEventMetrics(options: {
    persistAssetRequests?: boolean;
    syncManualAssetRequests?: boolean;
    persistedState?: AppDTOs.ActivitySubEventResourceStateDTO | null;
    activityDelta?: number;
    assignmentQuantityUpdates?: readonly SubEventResourceAssignmentQuantityUpdate[];
  } = {}): void {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return;
    }
    const { persistedState = null, assignmentQuantityUpdates = [] } = options;
    const activityDelta = options.activityDelta === undefined
      ? undefined
      : Math.trunc(Number(options.activityDelta) || 0);
    const nextSubEvent = ActivityResourceBuilder.withPersistedResourceMetrics(
      this.cloneSubEvent(context.subEvent), persistedState,
      type => this.subEventAssetCapacityMetrics(context.subEvent, type, { normalizeStore: false })
    );
    const metricsChanged = ActivityResourceBuilder.capacityMetricsChanged(context.subEvent, nextSubEvent);
    const nextContext = metricsChanged
      ? {
        ...context,
        subEvent: nextSubEvent
      }
      : context;
    if (metricsChanged) {
      this.resourcePopupStore.popupContextRef.set(nextContext);
    }
    if (metricsChanged || assignmentQuantityUpdates.length > 0 || activityDelta !== undefined) {
      this.resourcePopupStore.publishSubEventResourceMetrics(nextContext, {
        activityDelta,
        assignmentQuantityUpdates
      });
    }
    if (options.syncManualAssetRequests !== false) {
      this.syncSubEventManualAssetRequests(nextContext.subEvent, options.persistAssetRequests);
    }
  }

  private applyAssignedAssetMemberStatusChange(
    assetType: AppConstants.AssetType,
    change: AppDTOs.AssetMemberStatusChangeDTO
  ): void {
    const context = this.resourcePopupStore.popupContextRef();
    if (
      !context
      || change.eventId !== context.ownerId
      || change.subEventId !== context.subEvent.id
      || change.userId !== this.activeUser().id.trim()
    ) {
      return;
    }
    const card = this.activeResources()?.byAssetId.get(change.assetId);
    if (card?.type !== assetType) {
      return;
    }
    const memberSync = this.activityStore.cacheActivityMemberStatusChange(change, {
      acceptedMembers: card.accepted,
      pendingMembers: card.pending,
      capacityTotal: card.capacityTotal
    });
    if (!memberSync) {
      return;
    }
    const { updatedMs: _updatedMs, ...memberSyncPayload } = memberSync;
    this.activityStore.emitActivityMembersSync({
      ...memberSyncPayload,
      ...(change.resourceAssignmentRemoved ? { resourceAssignmentRemoved: true } : {})
    });

    const resourceAssignmentRemoved = change.resourceAssignmentRemoved === true;
    const acceptedMemberDelta = resourceAssignmentRemoved
      ? -Math.max(0, Math.trunc(Number(card.accepted) || 0))
      : change.acceptedMemberDelta;
    const pendingMemberDelta = resourceAssignmentRemoved
      ? -Math.max(0, Math.trunc(Number(card.pending) || 0))
      : change.pendingMemberDelta;
    const assignmentSettings = resourceAssignmentRemoved
      ? this.visibleAssignedAssetSettings(context.subEvent.id, assetType, change.assetId, card.assetOwnerUserId)
      : undefined;
    this.activityStore.emitActivityResourceMemberDeltaSync({
      ownerId: context.ownerId,
      subEventId: context.subEvent.id,
      assetId: change.assetId,
      resourceType: assetType,
      acceptedMemberDelta,
      pendingMemberDelta,
      capacityMinDelta: resourceAssignmentRemoved
        ? -Math.max(0, Math.trunc(Number(assignmentSettings?.capacityMin) || 0))
        : 0,
      capacityMaxDelta: resourceAssignmentRemoved
        ? -Math.max(0, Math.trunc(Number(card.capacityTotal) || 0))
        : 0,
      ...(resourceAssignmentRemoved ? { resourceAssignmentRemoved: true } : {})
    });

    if (acceptedMemberDelta === 0 && pendingMemberDelta === 0 && !resourceAssignmentRemoved) {
      return;
    }
    this.syncPopupSubEventMetrics({
      syncManualAssetRequests: false,
      activityDelta: pendingMemberDelta
    });
    if (resourceAssignmentRemoved) {
      this.hydratePopupResourceState(context);
    }
  }

  private assignedAssetMemberStatusChange(
    assetId: string,
    context = this.resourcePopupStore.popupContextRef()
  ): AppDTOs.AssetMemberStatusChangeDTO | null {
    const change = this.activityStore.activityMembersSyncByOwnerId()[assetId]?.memberStatusChange ?? null;
    if (
      !context
      || !change
      || change.assetId !== assetId
      || change.eventId !== context.ownerId
      || change.subEventId !== context.subEvent.id
      || change.userId !== this.activeUser().id.trim()
    ) {
      return null;
    }
    return change;
  }

  private assignedAssetMembersSync(
    assetId: string,
    context = this.resourcePopupStore.popupContextRef(),
    members = this.activityStore.activityMembersSyncByOwnerId()
  ): ActivityMembersSyncState | null {
    const normalizedAssetId = assetId.trim();
    const sync = normalizedAssetId
      ? members[normalizedAssetId] ?? null
      : null;
    if (!context || !sync) {
      return null;
    }
    const eventId = `${sync.memberStatusChange?.eventId ?? sync.eventId ?? ''}`.trim();
    const subEventId = `${sync.memberStatusChange?.subEventId ?? sync.subEventId ?? ''}`.trim();
    return eventId === context.ownerId && subEventId === context.subEvent.id
      ? sync
      : null;
  }

  private syncSubEventManualAssetRequests(subEvent: ContractTypes.SubEventDTO, persist = false): void {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return;
    }
    const activeUser = this.activeUser();
    const manualRequest = ActivityResourceBuilder.manualAssetRequests(subEvent, context, activeUser);
    this.assetStore.syncManualAssetRequests(
      subEvent.id,
      type => this.resolveStageAssignments(subEvent.id, type).settings,
      (card, settings, previous) => {
        const supplied = card.type === AppConstants.ASSET_TYPE_SUPPLIES
          ? this.resourcePopupStore.supplyProvidedCount(subEvent.id, card.id)
          : 0;
        const quantity = supplied || AssetCardBuilder.runtimeQuantity(
          settings.quantity, this.assignedRuntimeQuantityMax(card)
        );
        return manualRequest(
          previous?.id ?? this.newManualAssignmentRequestId(subEvent.id, card.id), previous?.requestedAtIso, quantity
        );
      },
      {
        mutation: persist,
        persist: persist ? { ownerUserId: activeUser.id, service: this.assetsService } : undefined
      }
    );
  }

  private newManualAssignmentRequestId(subEventId: string, assetId: string): string {
    const generation = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${secureRandomUuid()}`;
    return `manual:${subEventId}:${assetId}:${generation}`;
  }

  private assetMemberEntries(
    card: ResourceAssetDTO,
    ownerUserId: string | null,
    subEventId?: string,
    eventId?: string,
    assetRequestId?: string
  ): ActivityContracts.ActivityMemberDTO[] {
    const seedBaseDate = new Date('2026-02-24T12:00:00');
    const requests = subEventId
      ? this.assetRequestsForView(card, subEventId, ownerUserId, eventId, assetRequestId)
      : card.requests;
    if (!requests.length) return [];
    const users = this.requestUsers();
    const requestedIds: string[] = [];
    const entries = requests.map(request => {
      const named = users.named(request);
      const requestUserId = request.userId || named?.id || request.id;
      if (requestUserId.trim()) requestedIds.push(requestUserId);
      const matchedUser = users.byId.get(requestUserId) ?? named;
      const userId = matchedUser?.id ?? requestUserId;
      const note = `${request.note ?? ''}`.toLowerCase();
      const pendingRequiresAdminApproval = request.status === 'pending'
        && !note.includes('owner approval')
        && !note.includes('join request');
      const pendingSource: AppConstants.ActivityPendingSource = request.status === 'pending'
        ? (pendingRequiresAdminApproval ? 'admin' : 'member')
        : null;
      const requestKind: AppConstants.ActivityMemberRequestKind = request.status === 'pending'
        ? (pendingRequiresAdminApproval ? 'invite' : 'join')
        : null;
      const seed = ActivityUtils.hashText(`asset-members:${card.id}:${request.id}:${userId}`);
      const actionAtIso = UiDateUtils.toIsoDateTime(UiDateUtils.addDays(seedBaseDate, -((seed % 90) + 1)));
      return {
        id: request.id,
        userId,
        name: request.name,
        initials: request.initials,
        gender: request.gender,
        city: matchedUser?.city ?? card.city,
        statusText: request.note,
        role: ownerUserId && userId === ownerUserId ? ('Manager' as const) : ('Member' as const),
        status: request.status === 'pending' ? 'pending' as const : 'accepted' as const,
        pendingSource,
        requestKind,
        invitedByUserId: pendingRequiresAdminApproval ? ownerUserId : null,
        invitedByActiveUser: pendingRequiresAdminApproval
          && ownerUserId === this.activeUser().id,
        metAtIso: actionAtIso,
        actionAtIso,
        metWhere: card.title,
        avatarUrl: ActivityUtils.firstImageUrl(matchedUser?.images),
        profile: matchedUser ?? null
      };
    });
    void this.usersService.warmCachedUsers(requestedIds);
    return entries;
  }

  private createFallbackUser(userId: string): UserDto { return ActivityUtils.createFallbackUser(userId); }

  private cloneSubEvent(subEvent: ContractTypes.SubEventDTO): ContractTypes.SubEventDTO {
    return {
      ...subEvent,
      pricing: subEvent.pricing ? PricingBuilder.clonePricingConfig(subEvent.pricing) : undefined
    };
  }

  private cloneAsset(card: ResourceAssetDTO): ResourceAssetDTO { return AssetCardBuilder.cloneResourceCard(card); }

  private cloneFallbackCards(
    fallbackCardsByType?: Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>>
  ): Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>> {
    return AssetCardBuilder.cloneFallbackCards(fallbackCardsByType);
  }

  private applyGroupScopedAssetSnapshot(
    subEvent: ContractTypes.SubEventDTO,
    type: AppConstants.AssetType,
    group: { pending?: number; capacityMin?: number; capacityMax?: number }
  ): ContractTypes.SubEventDTO {
    const scopedPending = Number.isFinite(Number(group.pending)) ? Math.max(0, Math.trunc(Number(group.pending))) : undefined;
    const scopedMin = Number.isFinite(Number(group.capacityMin)) ? Math.max(0, Math.trunc(Number(group.capacityMin))) : undefined;
    const scopedMax = Number.isFinite(Number(group.capacityMax)) ? Math.max(0, Math.trunc(Number(group.capacityMax))) : undefined;
    if (type === AppConstants.ASSET_TYPE_TRANSPORT) {
      return {
        ...subEvent,
        carsPending: scopedPending ?? subEvent.carsPending,
        carsCapacityMin: scopedMin ?? subEvent.carsCapacityMin,
        carsCapacityMax: scopedMax ?? subEvent.carsCapacityMax
      };
    }
    if (type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return {
        ...subEvent,
        accommodationPending: scopedPending ?? subEvent.accommodationPending,
        accommodationCapacityMin: scopedMin ?? subEvent.accommodationCapacityMin,
        accommodationCapacityMax: scopedMax ?? subEvent.accommodationCapacityMax
      };
    }
    return {
      ...subEvent,
      suppliesPending: scopedPending ?? subEvent.suppliesPending,
      suppliesCapacityMin: scopedMin ?? subEvent.suppliesCapacityMin,
      suppliesCapacityMax: scopedMax ?? subEvent.suppliesCapacityMax
    };
  }

  private assetMemberCounts(card: ResourceAssetDTO, subEventId: string, managerUserId: string | null) {
    const counts = { accepted: 0, pending: 0 };
    const requests = subEventId ? this.assetRequestsForView(card, subEventId, managerUserId) : card.requests;
    requests.forEach(request => {
      if (request.status === 'accepted') counts.accepted++;
      if (request.status === 'pending') counts.pending++;
    });
    return counts;
  }

  private subEventDisplayName(subEvent: ContractTypes.SubEventDTO | null | undefined): string {
    return `${subEvent?.name ?? ''}`.trim();
  }

  private openGoogleMapsSearch(query: string): void { return ActivityUtils.openGoogleMapsSearch(query); }

  private openGoogleMapsDirections(stops: string[]): void { return ActivityUtils.openGoogleMapsDirections(stops); }
}
