import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { input, ErrorHandler, ChangeDetectionStrategy } from '@angular/core';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import {
  clampNumber,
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
import {
} from '../../../shared/core/base/services/content/share-tokens.service';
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

interface ResourceAssignmentRemovalRequest {
  assetId: string;
  assetOwnerUserId: string;
  title: string;
}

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

  private async loadReadonlyAssetEditor(generation: ReturnType<AssetStore['openAssetEditorEdit']>, sourceCard: ResourceAssetDTO, ownerUserId: string): Promise<void> {
    void this.assetPopupStore.ensureAssetPopupLoaded();
    if (!ownerUserId) {
      this.assetStore.setAssetEditorLoading(false);
      return;
    }
    try {
      const loadedCard = await this.assetsService.loadOwnedAssetDetailById(ownerUserId, sourceCard.id);
      if (!this.assetStore.isCurrentAssetEditorLoad(generation, sourceCard.id)) {
        return;
      }
      if (loadedCard) {
        this.assetStore.applyAssetEditorForm(loadedCard.id, AssetCardBuilder.visibilityFromCard(loadedCard), AssetCardBuilder.buildAssetFormFromCard(loadedCard));
      }
      this.assetStore.setAssetEditorLoading(false);
    }
    catch {
      if (this.assetStore.isCurrentAssetEditorLoad(generation, sourceCard.id)) {
        this.assetStore.setAssetEditorLoading(false);
      }
    }
  }

  private manualAssignmentRequest(card: ResourceAssetDTO, subEvent: ContractTypes.SubEventDTO, ownerId: string, parentTitle: string, activeUser: UserDto, existing: AppDTOs.AssetMemberRequestDTO | null, quantity: number): AppDTOs.AssetMemberRequestDTO {
    return {
        id: existing?.id ?? this.newManualAssignmentRequestId(subEvent.id, card.id),
        userId: activeUser.id,
        name: activeUser.name,
        initials: activeUser.initials,
        gender: activeUser.gender,
        status: 'accepted',
        note: 'Reserved and assigned by the owner.',
        requestKind: 'manual',
        requestedAtIso: existing?.requestedAtIso ?? new Date().toISOString(),
        booking: this.assetRequestBookingForSubEvent(subEvent, quantity, ownerId, parentTitle)
      };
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

  private get users(): UserDto[] {
    return this.usersService.peekCachedUsers();
  }

  private ownedAssetCards(): ResourceAssetDTO[] {
    return this.assetStore.assetCards();
  }

  private get userById(): Map<string, UserDto> {
    return new Map(this.users.map(user => [user.id, user]));
  }

  private pendingAssignSaveAbortController: AbortController | null = null;
  private pendingAssignSaveRequestVersion = 0;
  private lastResourcePopupOutletActionRequestId = 0;
  private ownedAssetsHydrationLoadedUserId = '';
  private ownedAssetsHydrationLoadingUserId = '';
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
      this.handleOwnedAssetDeleted(deletedAssetEvent.cardId);
    });

    effect(() => {
      const request = this.memberMenuStore.activitiesNavigationRequest();
      if (!request || (request.type !== 'chatResource' && request.type !== 'assetExplore')) {
        return;
      }
      this.memberMenuStore.clearActivitiesNavigationRequest();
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
    const cards = this.resourceCards();
    const context = this.resourcePopupStore.popupContextRef();
    const memberSyncByOwnerId = this.activityStore.activityMembersSyncByOwnerId();
    const converterOptions = this.resourceInfoCardConverterOptions(memberSyncByOwnerId);
    return {
      filter: this.resourcePopupStore.resourceFilterRef(),
      metricIdentity: context ? this.chatMetricIdentity(context) : '',
      filterCounts: this.resourceFilterCounts(),
      canAssign: context?.viewOnly !== true,
      items: cards.map(card => {
        const memberSync = card.sourceRequestId
          ? null
          : this.assignedAssetMembersSync(card.sourceAssetId ?? '', context);
        const displayCard = memberSync
          ? {
              ...card,
              accepted: memberSync.acceptedMembers,
              pending: card.type === AppConstants.ASSET_TYPE_SUPPLIES
                ? card.pending
                : memberSync.pendingMembers
            }
          : card;
        return {
          card: displayCard,
          infoCard: ActivitySubEventResourceInfoCardConverter.convert(
            displayCard,
            converterOptions
          )
        };
      })
    };
  });

  private chatMetricIdentity(context: ResourcePopupContext): string {
    return this.chatMetricIdentityFromParts(
      context.ownerId,
      context.subEvent.id,
      context.groupId,
      context.subEvent.runtimeKind,
      context.subEvent.eventId
    );
  }

  private chatMetricIdentityFromParts(
    ownerIdValue: string | null | undefined,
    subEventIdValue: string | null | undefined,
    groupIdValue?: string | null,
    runtimeKindValue?: string | null,
    eventIdValue?: string | null
  ): string {
    const scope = ActivityResourceBuilder.runtimeResourceScopeIdentity({
      ownerId: ownerIdValue,
      subEventId: subEventIdValue,
      groupId: groupIdValue,
      runtimeKind: runtimeKindValue,
      eventId: eventIdValue
    });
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
    const ownerId = `${ownerIdValue ?? ''}`.trim();
    const subEventId = `${subEventIdValue ?? ''}`.trim();
    const groupId = `${groupIdValue ?? ''}`.trim();
    if (ownerId && subEventId && groupId) {
      return this.scopedGroupOwnerId(ownerId, subEventId, groupId);
    }
    if (ownerId && subEventId) {
      return `${ownerId}:${subEventId}`;
    }
    return groupId || subEventId || ownerId;
  }

  private scopedGroupOwnerId(ownerId: string, subEventId: string, groupId: string): string {
    const suffix = `:${subEventId}:${groupId}`;
    return ownerId.endsWith(suffix) ? ownerId : `${ownerId}${suffix}`;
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
      activeUserAssets: this.resourceSourceAssetCards(context),
      assetSettingsByKey: this.resourcePopupStore.assignedAssetSettingsByKey,
      users: this.users,
      eventCreatorUserId: eventRecord?.creatorUserId ?? context?.assetOwnerUserId ?? null,
      memberSyncByOwnerId
    };
  }

  private resourceSourceAssetCards(context: ResourcePopupContext | null): ResourceAssetDTO[] {
    const cardsByIdentity = new Map<string, ResourceAssetDTO>();
    const add = (card: ResourceAssetDTO): void => {
      cardsByIdentity.set(`${card.type}:${card.id}`, card);
    };
    this.ownedAssetCards().forEach(add);
    if (!context) {
      return [...cardsByIdentity.values()];
    }
    for (const type of AppConstants.ASSET_TYPES) {
      (context.fallbackCardsByType[type] ?? []).forEach(add);
    }
    for (const state of this.visibleResourceStates(context)) {
      for (const type of AppConstants.ASSET_TYPES) {
        (state.fallbackAssetCardsByType?.[type] ?? []).forEach(add);
      }
    }
    return [...cardsByIdentity.values()];
  }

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
    const managerUserId = sourceCard?.ownerUserId?.trim() || (
      card.type === AppConstants.ASSET_TYPE_TRANSPORT || card.type === AppConstants.ASSET_TYPE_ACCOMMODATION
        ? this.assignedAssetManagerUserId(context.subEvent.id, card.type, card.sourceAssetId || '')
        : null
    );
    const target = this.resolveResourceReportTarget(card);
    const targetUserId = target?.userId.trim() || managerUserId || '';
    if (!targetUserId || targetUserId === activeUserId) {
      return;
    }
    if (!sourceCard) {
      await this.usersService.warmCachedUsers([targetUserId]);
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
      avatar: ActivityUtils.initialsFromText(sourceCard?.ownerName || target?.name || sourceCard?.title || card.title),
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
    await this.openStackedResourceServiceChat(chat);
  }

  private async openStackedResourceServiceChat(chat: ChatDTO): Promise<void> {
    await this.activitiesStore.ensureEventChatPopupLoaded();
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

  private resolveResourceReportTarget(card: AppDTOs.SubEventResourceCardDTO): {
    userId: string;
    name: string;
    ownerType: AppConstants.ActivityMemberOwnerType;
  } | null {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return null;
    }
    const sourceCard = card.sourceAssetId && card.type !== 'Members'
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
      ?? this.users[0]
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
      ?? this.ownedAssetCards().find(card => card.id === requestedAssetId)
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
    void this.assetPopupStore.ensureAssetPopupLoaded();
    if (!viewerUserId) {
      this.assetStore.setAssetEditorLoading(false);
      return;
    }
    try {
      const loadedCard = await this.assetsService.loadOwnedAssetDetailById(viewerUserId, normalizedAssetId);
      if (!this.assetStore.isCurrentAssetEditorLoad(generation, normalizedAssetId)) {
        return;
      }
      if (loadedCard) {
        this.assetStore.applyAssetEditorForm(
          loadedCard.id,
          AssetCardBuilder.visibilityFromCard(loadedCard),
          AssetCardBuilder.buildAssetFormFromCard(loadedCard)
        );
      }
      this.assetStore.setAssetEditorLoading(false);
    } catch {
      if (this.assetStore.isCurrentAssetEditorLoad(generation, normalizedAssetId)) {
        this.assetStore.setAssetEditorLoading(false);
      }
    }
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
        metricIdentity: this.chatMetricIdentityFromParts(
          request.ownerId,
          request.subEventId,
          group?.id,
          request.runtimeKind,
          request.eventId
        ),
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
    const assetOwnerUserId = `${request.assetOwnerUserId ?? this.activeUser().id}`.trim();
    const scope = await this.activityResourcesService.querySubEventResourceScope(
      context.ownerId,
      context.subEvent.id,
      assetOwnerUserId
    );
    if (this.destroyed || version !== this.subEventResourceOpenVersion) {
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
    this.closeAssignPopup(false);
    if (options.initialScope) {
      this.applyPersistedPopupState(options.initialScope.viewerState);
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

  private hydratePopupResourceState(context: ResourcePopupContext): void {
    const ownerId = context.ownerId.trim();
    const subEventId = context.subEvent.id.trim();
    const assetOwnerUserId = `${context.assetOwnerUserId ?? this.activeUser().id}`.trim();
    if (!ownerId || !subEventId || !assetOwnerUserId) {
      return;
    }
    const applyScope = (scope: AppDTOs.ActivitySubEventResourceScopeDTO | null): void => {
      const activeContext = this.resourcePopupStore.popupContextRef();
      const activeAssetOwnerUserId = `${activeContext?.assetOwnerUserId ?? this.activeUser().id}`.trim();
      if (
        !scope
        || !activeContext
        || activeContext.ownerId !== ownerId
        || activeContext.subEvent.id !== subEventId
        || activeAssetOwnerUserId !== assetOwnerUserId
        || scope.viewerState.assetOwnerUserId !== assetOwnerUserId
      ) {
        return;
      }
      this.resourcePopupStore.setVisibleResourceStates(scope.visibleStates);
      this.applyPersistedPopupState(scope.viewerState);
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
    const peekedCards = this.assetsService.peekOwnedAssetsByUser(activeUserId);
    const ownerChanged = this.assetStore.activeOwnerUserIdRef().trim() !== activeUserId;
    if (ownerChanged) {
      this.assetStore.setActiveOwnerUserId(activeUserId);
    }
    if (ownerChanged || (this.assetStore.assetCards().length === 0 && peekedCards.length > 0)) {
      this.assetStore.applyAssetCards(peekedCards, { reloadList: false });
    }
    if (
      this.ownedAssetsHydrationLoadedUserId === activeUserId
      || this.ownedAssetsHydrationLoadingUserId === activeUserId
    ) {
      return;
    }
    this.ownedAssetsHydrationLoadingUserId = activeUserId;
    void this.assetsService.queryOwnedAssetsByUser(activeUserId)
      .then(cards => {
        if (this.activeUser().id.trim() !== activeUserId) {
          return;
        }
        this.assetStore.setActiveOwnerUserId(activeUserId);
        this.assetStore.applyAssetCards(cards, { reloadList: false });
        this.ownedAssetsHydrationLoadedUserId = activeUserId;
      })
      .finally(() => {
        if (this.ownedAssetsHydrationLoadingUserId === activeUserId) {
          this.ownedAssetsHydrationLoadingUserId = '';
        }
      });
  }

  private closeAssignPopup(apply = false): void {
    if (apply) {
      return;
    }
    this.abortPendingAssignSaveRequest();
    this.resourcePopupStore.pendingAssignSaveRef.set(null);
    this.resourcePopupStore.assignContextRef.set(null);
    this.resourcePopupStore.selectedAssignAssetIdsRef.set([]);
    this.assetPopupStore.basketVisibleRef.set(false);
    this.assetStore.closeAssetPopup();
    this.assetPopupStore.resetTicketState();
    this.assetPopupStore.primaryVisibleRef.set(false);
  }

  private applyPersistedPopupState(state: AppDTOs.ActivitySubEventResourceStateDTO): void {
    const normalizedState = ActivityResourceBuilder.normalizeState(state, state);
    if (!normalizedState) {
      return;
    }
    this.resourcePopupStore.upsertVisibleResourceState(normalizedState);
    const activeContext = this.resourcePopupStore.popupContextRef();
    const nextContext = (
      activeContext
      && activeContext.ownerId === normalizedState.ownerId
      && activeContext.subEvent.id === normalizedState.subEventId
    )
      ? {
        ...activeContext,
        fallbackCardsByType: this.mergePersistedFallbackCards(
          activeContext.fallbackCardsByType,
          normalizedState.fallbackAssetCardsByType,
          normalizedState.subEventId
        )
      }
      : null;
    for (const type of AppConstants.ASSET_TYPES) {
      this.resourcePopupStore.assignedAssetIdsByKey[ActivityResourceBuilder.subEventAssetAssignmentKey(normalizedState.subEventId, type)] = [
        ...(normalizedState.assetAssignmentIds[type] ?? [])
      ];
      this.resourcePopupStore.assignedAssetSettingsByKey[ActivityResourceBuilder.subEventAssetAssignmentKey(normalizedState.subEventId, type)] = {
        ...(normalizedState.assetSettingsByType[type] ?? {})
      };
    }
    for (const key of Object.keys(this.resourcePopupStore.supplyContributionEntriesByAssignmentKey)) {
      if (key.startsWith(`${normalizedState.subEventId}:`)) {
        delete this.resourcePopupStore.supplyContributionEntriesByAssignmentKey[key];
      }
    }
    for (const [assetId, entries] of Object.entries(normalizedState.supplyContributionEntriesByAssetId)) {
      this.resourcePopupStore.supplyContributionEntriesByAssignmentKey[ActivityResourceBuilder.subEventSupplyAssignmentKey(normalizedState.subEventId, assetId)] = entries
        .map(entry => ({ ...entry }));
    }
    if (nextContext) {
      // Publish the reactive context only after the assignment maps are complete so
      // the resulting render observes the fetched IDs and fallback cards together.
      this.resourcePopupStore.popupContextRef.set(nextContext);
    }
  }

  private persistPopupResourceState(context: ResourcePopupContext | null = this.resourcePopupStore.popupContextRef()): void {
    if (context?.viewOnly) {
      return;
    }
    const nextState = this.buildPopupResourceState(context);
    if (!nextState) {
      return;
    }
    void this.activityResourcesService.replaceSubEventResourceState(nextState);
  }

  private buildPopupResourceState(
    context: ResourcePopupContext | null = this.resourcePopupStore.popupContextRef()
  ): AppDTOs.ActivitySubEventResourceStateDTO | null {
    if (!context) {
      return null;
    }
    const ownerId = context.ownerId.trim();
    const subEventId = context.subEvent.id.trim();
    const assetOwnerUserId = `${context.assetOwnerUserId ?? this.activeUser().id}`.trim();
    if (!ownerId || !subEventId || !assetOwnerUserId) {
      return null;
    }
    return {
      ownerId,
      subEventId,
      assetOwnerUserId,
      assetAssignmentIds: {
        [AppConstants.ASSET_TYPE_TRANSPORT]: [...this.resolveSubEventAssignedAssetIds(subEventId, AppConstants.ASSET_TYPE_TRANSPORT)],
        [AppConstants.ASSET_TYPE_ACCOMMODATION]: [...this.resolveSubEventAssignedAssetIds(subEventId, AppConstants.ASSET_TYPE_ACCOMMODATION)],
        [AppConstants.ASSET_TYPE_SUPPLIES]: [...this.resolveSubEventAssignedAssetIds(subEventId, AppConstants.ASSET_TYPE_SUPPLIES)]
      },
      assetSettingsByType: {
        [AppConstants.ASSET_TYPE_TRANSPORT]: { ...this.getSubEventAssignedAssetSettings(subEventId, AppConstants.ASSET_TYPE_TRANSPORT) },
        [AppConstants.ASSET_TYPE_ACCOMMODATION]: { ...this.getSubEventAssignedAssetSettings(subEventId, AppConstants.ASSET_TYPE_ACCOMMODATION) },
        [AppConstants.ASSET_TYPE_SUPPLIES]: { ...this.getSubEventAssignedAssetSettings(subEventId, AppConstants.ASSET_TYPE_SUPPLIES) }
      },
      supplyContributionEntriesByAssetId: Object.fromEntries(
        this.resolveSubEventAssignedAssetIds(subEventId, AppConstants.ASSET_TYPE_SUPPLIES).map(assetId => [
          assetId,
          this.subEventSupplyContributionEntries(subEventId, assetId).map(entry => ({ ...entry }))
        ])
      ),
      fallbackAssetCardsByType: {
        [AppConstants.ASSET_TYPE_TRANSPORT]: this.persistedAssignedFallbackCards(context, AppConstants.ASSET_TYPE_TRANSPORT),
        [AppConstants.ASSET_TYPE_ACCOMMODATION]: this.persistedAssignedFallbackCards(context, AppConstants.ASSET_TYPE_ACCOMMODATION),
        [AppConstants.ASSET_TYPE_SUPPLIES]: this.persistedAssignedFallbackCards(context, AppConstants.ASSET_TYPE_SUPPLIES)
      }
    };
  }

  closeResourcePopup(): void {
    this.resourcePopupStore.closeResourcePopup();
    this.abortPendingAssignSaveRequest();
    this.resourcePopupStore.pendingAssignSaveRef.set(null);
    this.resourcePopupStore.assignContextRef.set(null);
    this.resourcePopupStore.selectedAssignAssetIdsRef.set([]);
    this.assetPopupStore.basketVisibleRef.set(false);
    this.assetStore.closeAssetPopup();
    this.assetPopupStore.resetTicketState();
    this.assetPopupStore.primaryVisibleRef.set(false);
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
    const card = this.resourceCards().find(item => item.id === viewId || `${item.sourceAssetId ?? ''}`.trim() === viewId) ?? null;
    if (card && context) {
      const source = card.sourceAssetId
        ? this.resolveSubEventAssignedAssetCard(context.subEvent.id, card.type as AppConstants.AssetType, card.sourceAssetId)
        : null;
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
    await this.loadReadonlyAssetEditor(generation, sourceCard, ownerUserId);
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
    const defaultRange = ActivityResourceBuilder.defaultAssetExploreRange(context.subEvent);
    const startAtIso = `${request.booking?.startAtIso ?? defaultRange.startAtIso}`.trim() || defaultRange.startAtIso;
    const endAtIso = `${request.booking?.endAtIso ?? defaultRange.endAtIso}`.trim() || defaultRange.endAtIso;
    const quantity = Math.max(1, Math.trunc(Number(request.booking?.quantity) || 1));
    const paymentSessionId = `${request.booking?.paymentSessionId ?? ''}`.trim();
    const paymentAudit = paymentSessionId
      ? await this.eventsService.loadCheckoutPaymentAudit(this.activeUser().id, sourceCard.id, paymentSessionId)
      : null;
    const calculatedPricing = PricingBuilder.resolveAssetBorrowPricing({
      pricing: sourceCard.pricing,
      totalQuantity: this.assignedBorrowTotalQuantity(sourceCard, request),
      requestedQuantity: quantity,
      startAtIso,
      endAtIso,
      requests: sourceCard.requests,
      excludeRequestId: request.id
    });
    const amount = paymentAudit
      ? Math.max(0, Number(paymentAudit.amount) || 0)
      : Number.isFinite(request.booking?.totalAmount)
        ? Math.max(0, Number(request.booking?.totalAmount))
        : calculatedPricing.amount;
    const currency = `${paymentAudit?.currency ?? request.booking?.currency ?? calculatedPricing.currency ?? 'USD'}`.trim() || 'USD';
    const timeframe = ActivityResourceBuilder.assetRequestTimeframeLabel(startAtIso, endAtIso);
    const auditRows = paymentAudit
      ? (paymentAudit.pricingSummaryRows.length > 0
        ? paymentAudit.pricingSummaryRows.map(row => ({ ...row }))
        : paymentAudit.lineItems.map((lineItem, index) => ({
          key: `base-payment-audit-${lineItem.id || index}`,
          label: lineItem.label,
          detail: lineItem.detail || timeframe,
          amount: Math.max(0, Number(lineItem.amount) || 0),
          currency: lineItem.currency?.trim() || currency,
          multiplier: null
        })))
      : [];
    const useCalculatedRows = !paymentAudit && (!Number.isFinite(request.booking?.totalAmount)
      || amount === calculatedPricing.amount);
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
        startAt: paymentAudit?.bookingStartAtIso ?? startAtIso,
        endAt: paymentAudit?.bookingEndAtIso ?? endAtIso,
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
      pricingPreview: {
        rows: paymentAudit
          ? (auditRows.length > 0
            ? auditRows
            : [{
              key: 'base-payment-audit',
              label: sourceCard.title,
              detail: timeframe,
              amount,
              currency
            }])
          : useCalculatedRows
            ? calculatedPricing.rows.map(row => ({ ...row }))
            : [{
              key: 'base-borrow',
              label: 'pricing.base',
              detail: timeframe,
              amount,
              currency
            }],
        totalAmount: amount,
        currency
      },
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
    await this.loadReadonlyAssetEditor(generation, sourceCard, ownerUserId);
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
    const routes = this.resolveViewableCarRoutes(
      routeSettings?.routes,
      card.routes,
      this.assetRouteValues(sourceCard)
    ).map(stop => stop.trim()).filter(Boolean);
    return {
      routeEnabled: routeSettings?.routeEnabled ?? routes.length > 0,
      routes,
      editable: !card.sourceRequestId
        && this.canEditAssignedAssetRuntimeRoute(subEventId, sourceCard, assetId),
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
    const quantity = this.normalizeAssignedRuntimeQuantity(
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
      runtimeState.onChange = nextQuantity => {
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
        subEventId,
        type,
        assetId,
        state
      );
    }
    return runtimeState;
  }

  private canEditAssignedAssetRuntimeRoute(
    subEventId: string,
    sourceCard: ResourceAssetDTO,
    assetId: string
  ): boolean {
    return this.canEditAssignedAssetRuntimeAssignment(subEventId, sourceCard, assetId);
  }

  private canEditAssignedAssetRuntimeAssignment(
    subEventId: string,
    sourceCard: ResourceAssetDTO,
    assetId: string
  ): boolean {
    const activeUserId = this.activeUser().id.trim();
    if (!activeUserId) {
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
    const acceptedMembers = fallbackMembers.filter(member => member.status === 'accepted').length;
    const pendingMembers = fallbackMembers.filter(member => member.status === 'pending').length;
    const capacityTotal = this.assignedAssetOccupancyCapacityTotal(sourceCard, assignmentSettings);
    const subtitle = `${sourceCard.title} · ${this.subEventDisplayName(context.subEvent) || 'Sub Event'}`;
    const parentOwner = this.resourceMemberParent(context);
    const activeUserId = this.activeUser().id.trim();
    const scopedBorrowRequests = sourceCard.requests.filter(request =>
      request.requestKind === 'borrow'
      && ActivityResourceBuilder.isSubEventScopedAssetRequest(
        request,
        context.subEvent.id,
        context.ownerId
      )
    );
    const scopedBorrowAsset = scopedBorrowRequests.length > 0;
    const canTakeOverScopedAsset = scopedBorrowAsset
      && managerUserId !== null
      && managerUserId !== activeUserId
      && scopedBorrowRequests.some(request => request.userId === activeUserId && request.status === 'accepted')
      && !scopedBorrowRequests.some(request => request.userId === managerUserId && request.status === 'accepted');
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
      onMembersChanged: (members, statusChange) => {
        const acceptedMemberCount = members.filter(member => member.status === 'accepted').length;
        const pendingMemberCount = members.filter(member => member.status === 'pending').length;
        if (!statusChange && !card.sourceRequestId) {
          this.activityStore.emitActivityMembersSync({
            id: sourceCard.id,
            eventId: context.ownerId,
            subEventId: context.subEvent.id,
            acceptedMembers: acceptedMemberCount,
            pendingMembers: pendingMemberCount,
            capacityTotal: Math.max(acceptedMemberCount, capacityTotal)
          });
        }
        this.hydratePopupResourceState(context);
      },
      onTakeOverAsset: canTakeOverScopedAsset && managerUserId
        ? () => this.openScopedAssetTakeOver(card, sourceCard, managerUserId)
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

  resourceCards(): AppDTOs.SubEventResourceCardDTO[] {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return [];
    }
    return this.resourceCardsForType(context, this.resourcePopupStore.resourceFilterRef());
  }

  private resourceCardsForType(
    context: ResourcePopupContext,
    type: AppConstants.AssetType
  ): AppDTOs.SubEventResourceCardDTO[] {
    const visibleStates = this.visibleResourceStates(context);
    const states = visibleStates.length > 0
      ? visibleStates
      : [this.currentViewerResourceState(context)];
    const cardsByAssignment = new Map<string, AppDTOs.SubEventResourceCardDTO>();
    for (const state of states) {
      const fallbackCardById = new Map(
        (state.fallbackAssetCardsByType?.[type] ?? []).map(card => [card.id, card] as const)
      );
      for (const assetId of state.assetAssignmentIds[type] ?? []) {
        if (this.assignedAssetMembersSync(assetId, context)?.resourceAssignmentRemoved) {
          continue;
        }
        const card = fallbackCardById.get(assetId)
          ?? this.ownedAssetCards().find(item => item.id === assetId && item.type === type)
          ?? null;
        if (!card) {
          continue;
        }
        const assignmentSettings = state.assetSettingsByType[type]?.[card.id];
        const managerUserId = AppConstants.isAssetType(type)
          ? (`${assignmentSettings?.addedByUserId ?? ''}`.trim() || null)
          : null;
        const borrowRequests = this.assignedBorrowRequestsForCards(
          card,
          context.subEvent.id,
          managerUserId
        );
        const instances: Array<AppDTOs.AssetMemberRequestDTO | null> = borrowRequests.length > 0
          ? borrowRequests
          : [null];
        for (const request of instances) {
          const assignmentKey = request ? `${card.id}:request:${request.id}` : card.id;
          const existing = cardsByAssignment.get(assignmentKey);
          const requestQuantity = request
            ? this.assignedRuntimeQuantityValue(request.booking?.quantity)
            : null;
          const accepted = request
            ? (request.status === 'accepted' ? 1 : 0)
            : card.type === AppConstants.ASSET_TYPE_SUPPLIES
              ? visibleStates
                  .flatMap(item => item.supplyContributionEntriesByAssetId[card.id] ?? [])
                  .reduce((sum, entry) => sum + Math.max(0, Math.trunc(Number(entry.quantity) || 0)), 0)
              : this.assetAcceptedCount(card, context.subEvent.id, managerUserId);
          const pending = request
            ? (request.status === 'pending' ? 1 : 0)
            : this.assetPendingCount(card, context.subEvent.id, managerUserId);
          cardsByAssignment.set(assignmentKey, {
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
            pending: Math.max(existing?.pending ?? 0, pending),
            isMembers: false
          });
        }
      }
    }
    return this.numberRepeatedResourceCards([...cardsByAssignment.values()]);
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
    return this.subEventScopedAssetRequests(card, subEventId)
      .filter(request => request.requestKind === 'borrow')
      .filter(request => request.status === 'accepted' || request.status === 'pending')
      .filter(request => ActivityUtils.resolveAssetRequestUserId(request, this.users) === normalizedManagerUserId)
      .sort((left, right) => {
        const leftTime = UiDateUtils.dateTimeMs(left.requestedAtIso) ?? 0;
        const rightTime = UiDateUtils.dateTimeMs(right.requestedAtIso) ?? 0;
        return leftTime - rightTime || left.id.localeCompare(right.id);
      });
  }

  private numberRepeatedResourceCards(
    cards: readonly AppDTOs.SubEventResourceCardDTO[]
  ): AppDTOs.SubEventResourceCardDTO[] {
    const totalsByAssetId = new Map<string, number>();
    for (const card of cards) {
      const assetId = `${card.sourceAssetId ?? ''}`.trim();
      if (assetId) {
        totalsByAssetId.set(assetId, (totalsByAssetId.get(assetId) ?? 0) + 1);
      }
    }
    const sequenceByAssetId = new Map<string, number>();
    return cards.map(card => {
      const assetId = `${card.sourceAssetId ?? ''}`.trim();
      if (!assetId || (totalsByAssetId.get(assetId) ?? 0) < 2) {
        return card;
      }
      const sequence = (sequenceByAssetId.get(assetId) ?? 0) + 1;
      sequenceByAssetId.set(assetId, sequence);
      return {
        ...card,
        title: `${card.title} #${sequence}`
      };
    });
  }

  private visibleResourceStates(context: ResourcePopupContext): AppDTOs.ActivitySubEventResourceStateDTO[] {
    return this.resourcePopupStore.visibleResourceStates().filter(state => (
      state.ownerId === context.ownerId
      && state.subEventId === context.subEvent.id
    ));
  }

  private currentViewerResourceState(context: ResourcePopupContext): AppDTOs.ActivitySubEventResourceStateDTO {
    const subEventId = context.subEvent.id;
    return {
      ownerId: context.ownerId,
      subEventId,
      assetOwnerUserId: `${context.assetOwnerUserId ?? this.activeUser().id}`.trim(),
      assetAssignmentIds: Object.fromEntries(AppConstants.ASSET_TYPES.map(type => [
        type,
        this.resolveSubEventAssignedAssetIds(subEventId, type, { normalizeStore: false })
      ])),
      assetSettingsByType: Object.fromEntries(AppConstants.ASSET_TYPES.map(type => [
        type,
        this.getSubEventAssignedAssetSettings(subEventId, type, { normalizeStore: false })
      ])),
      supplyContributionEntriesByAssetId: Object.fromEntries(
        this.resolveSubEventAssignedAssetIds(
          subEventId,
          AppConstants.ASSET_TYPE_SUPPLIES,
          { normalizeStore: false }
        ).map(assetId => [assetId, this.subEventSupplyContributionEntries(subEventId, assetId)])
      ),
      fallbackAssetCardsByType: {
        [AppConstants.ASSET_TYPE_TRANSPORT]: this.persistedAssignedFallbackCards(
          context,
          AppConstants.ASSET_TYPE_TRANSPORT
        ),
        [AppConstants.ASSET_TYPE_ACCOMMODATION]: this.persistedAssignedFallbackCards(
          context,
          AppConstants.ASSET_TYPE_ACCOMMODATION
        ),
        [AppConstants.ASSET_TYPE_SUPPLIES]: this.persistedAssignedFallbackCards(
          context,
          AppConstants.ASSET_TYPE_SUPPLIES
        )
      }
    };
  }

  private visibleAssignedAssetSettings(
    subEventId: string,
    type: AppConstants.AssetType,
    assetId: string,
    assetOwnerUserId?: string | null
  ): AppDTOs.SubEventAssignedAssetSettingsDTO | undefined {
    const normalizedAssetOwnerUserId = `${assetOwnerUserId ?? ''}`.trim();
    const matchingStates = this.resourcePopupStore.visibleResourceStates().filter(candidate => (
      candidate.subEventId === subEventId
      && (candidate.assetAssignmentIds[type] ?? []).includes(assetId)
    ));
    const state = matchingStates.find(candidate => (
      !normalizedAssetOwnerUserId || candidate.assetOwnerUserId === normalizedAssetOwnerUserId
    )) ?? matchingStates[0];
    return state?.assetSettingsByType[type]?.[assetId]
      ?? this.getSubEventAssignedAssetSettings(subEventId, type)[assetId];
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
      : this.ownedAssetCards().some(item => item.id === card.id && item.type === card.type);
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
    eventId = `${this.resourcePopupStore.popupContextRef()?.ownerId ?? ''}`.trim()
  ): boolean {
    return ActivityResourceBuilder.isSubEventScopedAssetRequest(request, subEventId, eventId);
  }

  private subEventScopedAssetRequests(
    card: ResourceAssetDTO,
    subEventId: string,
    eventId = `${this.resourcePopupStore.popupContextRef()?.ownerId ?? ''}`.trim()
  ): AppDTOs.AssetMemberRequestDTO[] {
    return card.requests
      .filter(request => this.isSubEventScopedAssetRequest(request, subEventId, eventId))
      .map(request => ({
        ...request,
        booking: request.booking
          ? {
              ...request.booking,
              acceptedPolicyIds: [...(request.booking.acceptedPolicyIds ?? [])]
            }
          : null
      }));
  }

  private findAssignedAssetJoinRequest(
    card: ResourceAssetDTO,
    subEventId: string,
    activeUserId = this.activeUser().id
  ): AppDTOs.AssetMemberRequestDTO | null {
    return this.subEventScopedAssetRequests(card, subEventId)
      .find(request =>
        request.requestKind !== 'manual'
        && ActivityUtils.resolveAssetRequestUserId(request, this.users) === activeUserId
      ) ?? null;
  }

  private findBorrowedAssetRequest(
    card: ResourceAssetDTO,
    subEventId: string,
    activeUserId = this.activeUser().id,
    requestId?: string | null
  ): AppDTOs.AssetMemberRequestDTO | null {
    const normalizedRequestId = `${requestId ?? ''}`.trim();
    return this.subEventScopedAssetRequests(card, subEventId)
      .find(request =>
        request.requestKind === 'borrow'
        && (!normalizedRequestId || request.id === normalizedRequestId)
        && ActivityUtils.resolveAssetRequestUserId(request, this.users) === activeUserId
      ) ?? null;
  }

  private assignedAssetJoinMemberCounts(
    card: ResourceAssetDTO,
    subEventId: string,
    activeUserId = this.activeUser().id,
    managerUserId: string | null = null
  ): { accepted: number; pending: number; shareMemberCount: number } {
    const relevantRequests = this.assetRequestsForView(card, subEventId, managerUserId);
    const relevantUserIds = new Set(
      relevantRequests
        .filter(request => request.status === 'accepted' || request.status === 'pending' || request.requestKind === 'manual')
        .map(request => ActivityUtils.resolveAssetRequestUserId(request, this.users) || request.userId || request.id)
        .filter(value => `${value ?? ''}`.trim().length > 0)
    );
    if (`${activeUserId ?? ''}`.trim().length > 0) {
      relevantUserIds.add(activeUserId);
    }
    return {
      accepted: relevantRequests.filter(request => request.status === 'accepted').length,
      pending: relevantRequests.filter(request => request.status === 'pending').length,
      shareMemberCount: Math.max(1, relevantUserIds.size)
    };
  }

  private assetRequestsForView(
    card: ResourceAssetDTO,
    subEventId: string,
    managerUserId: string | null = null,
    eventId = `${this.resourcePopupStore.popupContextRef()?.ownerId ?? ''}`.trim()
  ): AppDTOs.AssetMemberRequestDTO[] {
    const requests = this.subEventScopedAssetRequests(card, subEventId, eventId);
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
    const visibleRequests = managerOwnsAsset
      ? requests.filter(request => {
          const requestUserId = ActivityUtils.resolveAssetRequestUserId(request, this.users) || `${request.userId ?? ''}`.trim();
          if (requestUserId !== normalizedManagerUserId) {
            return true;
          }
          return request.status === 'accepted' || request.requestKind === 'manual';
        })
      : requests;
    const hasManagerRequest = visibleRequests.some(request =>
      ActivityUtils.resolveAssetRequestUserId(request, this.users) === normalizedManagerUserId
      || `${request.userId ?? ''}`.trim() === normalizedManagerUserId
    );
    if (hasManagerRequest) {
      return visibleRequests;
    }
    const managerUser = this.userById.get(normalizedManagerUserId) ?? this.createFallbackUser(normalizedManagerUserId);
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
    activeUserId = this.activeUser().id,
    managerUserId: string | null = null
  ): AssignedAssetJoinPricingPreview {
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
    const shareMemberCount = this.assignedAssetJoinMemberCounts(card, subEvent.id, activeUserId, managerUserId).shareMemberCount;
    if (!normalized.enabled || basePricing.amount <= 0) {
      return {
        totalAmount: 0,
        shareAmount: 0,
        shareMemberCount,
        currency: basePricing.currency,
        chargeType: normalized.chargeType ?? null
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
      chargeType: normalized.chargeType ?? null
    };
  }

  openResourceMap(card: AppDTOs.SubEventResourceCardDTO, event?: Event): void {
    event?.stopPropagation();
    if (card.type !== AppConstants.ASSET_TYPE_TRANSPORT && card.type !== AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return;
    }
    const routes = ActivityResourceBuilder.normalizeAssetRoutes(card.type as AppConstants.AssetType, card.routes);
    if (card.type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      this.openGoogleMapsSearch(routes[0] ?? card.city);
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
    const existingRequest = this.findAssignedAssetJoinRequest(sourceCard, context.subEvent.id, this.activeUser().id);
    const activePolicies = AssetCardBuilder.assetPoliciesEnabled(sourceCard) ? sourceCard.policies ?? [] : [];
    const validPolicyIds = new Set(activePolicies.map(policy => `${policy.id ?? ''}`.trim()).filter(Boolean));
    const requiredPolicyIds = activePolicies
      .filter(policy => policy.required !== false)
      .map(policy => `${policy.id ?? ''}`.trim())
      .filter(Boolean);
    const dialog: AssignedAssetJoinDialogState = {
      cardId: card.id,
      type,
      sourceAssetId: sourceCard.id,
      acceptedPolicyIds: [...new Set([
        ...requiredPolicyIds,
        ...(existingRequest?.booking?.acceptedPolicyIds ?? [])
      ])]
        .map(item => `${item ?? ''}`.trim())
        .filter(item => item.length > 0 && validPolicyIds.has(item)),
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
    const takeOverCurrency = `${successorRequest.booking?.currency ?? sourceCard.pricing?.currency ?? 'USD'}`.trim() || 'USD';
    const activePolicies = AssetCardBuilder.assetPoliciesEnabled(sourceCard) ? sourceCard.policies ?? [] : [];
    const validPolicyIds = new Set(activePolicies.map(policy => `${policy.id ?? ''}`.trim()).filter(Boolean));
    const requiredPolicyIds = activePolicies
      .filter(policy => policy.required !== false)
      .map(policy => `${policy.id ?? ''}`.trim())
      .filter(Boolean);
    const dialog: AssignedAssetJoinDialogState = {
      cardId: resourceCard.id,
      type: sourceCard.type,
      sourceAssetId: sourceCard.id,
      mode: 'takeover',
      previousManagerUserId: previousManagerUserId.trim(),
      takeOverAmount,
      takeOverCurrency,
      acceptedPolicyIds: [...new Set([
        ...requiredPolicyIds,
        ...(successorRequest.booking?.acceptedPolicyIds ?? [])
      ])]
        .map(policyId => `${policyId ?? ''}`.trim())
        .filter(policyId => validPolicyIds.has(policyId)),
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
    void this.assetPopupStore.ensureAssetPopupLoaded();
    if (!loadDetail) {
      this.assetStore.setAssetEditorLoading(false);
      return;
    }
    try {
      const loadedCard = await this.assetsService.loadOwnedAssetDetailById(ownerUserId, sourceCard.id);
      if (!this.assetStore.isCurrentAssetEditorLoad(generation, sourceCard.id)) {
        return;
      }
      if (loadedCard) {
        this.assetStore.applyAssetEditorForm(
          loadedCard.id,
          AssetCardBuilder.visibilityFromCard(loadedCard),
          AssetCardBuilder.buildAssetFormFromCard(loadedCard)
        );
        const currentDialog = this.resourcePopupStore.assignedAssetJoinDialogRef();
        if (currentDialog?.sourceAssetId === loadedCard.id) {
          const activePolicies = AssetCardBuilder.assetPoliciesEnabled(loadedCard) ? loadedCard.policies ?? [] : [];
          const validPolicyIds = new Set(activePolicies.map(policy => `${policy.id ?? ''}`.trim()).filter(Boolean));
          const requiredPolicyIds = activePolicies
            .filter(policy => policy.required !== false)
            .map(policy => `${policy.id ?? ''}`.trim())
            .filter(Boolean);
          this.resourcePopupStore.assignedAssetJoinDialogRef.set({
            ...currentDialog,
            acceptedPolicyIds: [...new Set([
              ...requiredPolicyIds,
              ...currentDialog.acceptedPolicyIds
            ])].filter(policyId => validPolicyIds.has(policyId))
          });
        }
      }
      this.assetStore.setAssetEditorLoading(false);
    } catch {
      if (this.assetStore.isCurrentAssetEditorLoad(generation, sourceCard.id)) {
        this.assetStore.setAssetEditorLoading(false);
      }
    }
  }

  private assignedAssetJoinCheckoutState(
    sourceCard: ResourceAssetDTO,
    dialog: AssignedAssetJoinDialogState,
    context: ResourcePopupContext
  ): AssetEditorCheckoutState {
    const startAtIso = `${context.subEvent.startAt ?? ''}`.trim();
    const endAtIso = `${context.subEvent.endAt ?? ''}`.trim();
    const timeframe = ActivityResourceBuilder.assetRequestTimeframeLabel(startAtIso, endAtIso);
    const managerUserId = this.assignedAssetManagerUserId(
      context.subEvent.id,
      dialog.type,
      dialog.sourceAssetId
    );
    const pricing = this.resolveAssignedAssetJoinPricing(
      sourceCard,
      context.subEvent,
      this.activeUser().id,
      managerUserId
    );
    const takeOver = dialog.mode === 'takeover';
    const checkoutAmount = takeOver
      ? Math.max(0, Number(dialog.takeOverAmount) || 0)
      : pricing.shareAmount;
    const checkoutCurrency = takeOver
      ? (`${dialog.takeOverCurrency ?? pricing.currency}`.trim() || pricing.currency)
      : pricing.currency;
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
      onPolicyToggle: policyId => this.toggleAssignedAssetJoinPolicy(policyId),
      onPaymentMethodChange: paymentMethod => this.selectAssignedAssetTakeOverPaymentMethod(paymentMethod),
      onFooterItemSelect: (itemId, sourceEvent) => {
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
      onClose: () => this.closeAssignedAssetJoinDialog()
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
    const currentRequest = this.findAssignedAssetJoinRequest(sourceCard, context.subEvent.id, this.activeUser().id);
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
      onConfirm: () => this.confirmAssignedAssetLeave(
        sourceCard.id,
        sourceCard.type,
        context.ownerId,
        context.subEvent.id
      )
    });
  }

  private async confirmAssignedAssetLeave(
    assetId: string,
    assetType: AppConstants.AssetType,
    eventId: string,
    subEventId: string
  ): Promise<void> {
    const activeUserId = this.activeUser().id.trim();
    if (!activeUserId) {
      throw new Error('Unable to resolve the active member.');
    }
    const change = await this.assetsService.applyMemberStatusChange({
      assetId,
      eventId,
      subEventId,
      actorUserId: activeUserId,
      action: 'leave'
    });
    if (!change || change.status !== 'deleted') {
      throw new Error('The asset membership was not removed.');
    }
    this.applyAssignedAssetMemberStatusChange(assetType, change);
    if (this.resourcePopupStore.assignedAssetJoinDialogRef()?.sourceAssetId === assetId) {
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
    const normalizedPolicyId = `${policyId ?? ''}`.trim();
    if (!normalizedPolicyId) {
      return;
    }
    const context = this.resourcePopupStore.popupContextRef();
    const sourceCard = context
      ? this.resolveSubEventAssignedAssetCard(context.subEvent.id, dialog.type, dialog.sourceAssetId)
      : null;
    const policy = (sourceCard && AssetCardBuilder.assetPoliciesEnabled(sourceCard) ? sourceCard.policies ?? [] : [])
      .find(item => `${item.id ?? ''}`.trim() === normalizedPolicyId);
    if (!policy || policy.required !== false) {
      return;
    }
    const nextAccepted = new Set(dialog.acceptedPolicyIds.map(item => item.trim()).filter(Boolean));
    if (nextAccepted.has(normalizedPolicyId)) {
      nextAccepted.delete(normalizedPolicyId);
    } else {
      nextAccepted.add(normalizedPolicyId);
    }
    const nextDialog: AssignedAssetJoinDialogState = {
      ...dialog,
      acceptedPolicyIds: [...nextAccepted],
      error: null
    };
    this.resourcePopupStore.assignedAssetJoinDialogRef.set(nextDialog);
    this.syncAssignedAssetJoinCheckoutEditor(nextDialog);
  }

  canSubmitAssignedAssetJoin(): boolean {
    const dialog = this.resourcePopupStore.assignedAssetJoinDialogRef();
    const context = this.resourcePopupStore.popupContextRef();
    if (!dialog || !context || dialog.busy) {
      return false;
    }
    const sourceCard = this.resolveSubEventAssignedAssetCard(context.subEvent.id, dialog.type, dialog.sourceAssetId);
    if (!sourceCard) {
      return false;
    }
    const acceptedPolicyIds = new Set(dialog.acceptedPolicyIds.map(item => item.trim()).filter(Boolean));
    return !(AssetCardBuilder.assetPoliciesEnabled(sourceCard) ? sourceCard.policies ?? [] : [])
      .some(policy => policy.required !== false && !acceptedPolicyIds.has(`${policy.id ?? ''}`.trim()));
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
    const activePolicies = AssetCardBuilder.assetPoliciesEnabled(sourceCard) ? sourceCard.policies ?? [] : [];
    const validPolicyIds = new Set(activePolicies.map(policy => policy.id));
    const acceptedPolicyIds = [...new Set(dialog.acceptedPolicyIds.map(item => item.trim()).filter(Boolean))]
      .filter(item => validPolicyIds.has(item));
    const existingRequest = this.findAssignedAssetJoinRequest(sourceCard, context.subEvent.id, activeUser.id);
    const startAtIso = `${context.subEvent.startAt ?? ''}`.trim();
    const endAtIso = `${context.subEvent.endAt ?? ''}`.trim();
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
      booking: this.assetRequestBookingForRange(
        context.subEvent,
        context.ownerId,
        context.parentTitle,
        startAtIso,
        endAtIso,
        1,
        {
          totalAmount: pricing.shareAmount,
          currency: pricing.currency,
          acceptedPolicyIds
        }
      )
    };
    const busyDialog: AssignedAssetJoinDialogState = {
      ...dialog,
      acceptedPolicyIds,
      busy: true,
      error: null
    };
    this.resourcePopupStore.assignedAssetJoinDialogRef.set(busyDialog);
    this.assetStore.setAssetEditorCheckoutPending(true);
    const activeContext = this.resourcePopupStore.popupContextRef();
    if (!activeContext || activeContext.subEvent.id !== context.subEvent.id) {
      this.restoreAssignedAssetJoinAfterFailure({
        ...dialog,
        acceptedPolicyIds,
        busy: false,
        error: 'Unable to save the join request.'
      });
      return;
    }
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
      this.closeAssignedAssetJoinDialog();
    } catch {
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
    if (!dialog || dialog.mode !== 'takeover' || !context || dialog.busy) {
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

    const checkoutRequest = amount > 0
      ? this.scopedAssetTakeOverCheckoutRequest(sourceCard, dialog, context, activeUser.id)
      : null;
    if (amount > 0 && !dialog.paymentStep) {
      const busyDialog: AssignedAssetJoinDialogState = {
        ...dialog,
        busy: true,
        error: null
      };
      this.resourcePopupStore.assignedAssetJoinDialogRef.set(busyDialog);
      this.syncAssignedAssetJoinCheckoutEditor(busyDialog);
      try {
        await this.eventsService.saveCheckoutBasket(checkoutRequest!);
        const current = this.resourcePopupStore.assignedAssetJoinDialogRef();
        if (!current || current.mode !== 'takeover' || current.sourceAssetId !== dialog.sourceAssetId) {
          return;
        }
        const paymentDialog: AssignedAssetJoinDialogState = {
          ...current,
          paymentStep: true,
          busy: false,
          error: null
        };
        this.resourcePopupStore.assignedAssetJoinDialogRef.set(paymentDialog);
        this.syncAssignedAssetJoinCheckoutEditor(paymentDialog);
      } catch (error) {
        this.restoreAssignedAssetJoinAfterFailure({
          ...dialog,
          busy: false,
          error: this.checkoutErrorMessage(error, 'Unable to prepare the replacement payment.')
        });
      }
      return;
    }

    const providerWindow = onlinePayment ? this.paymentAuthorization.openProviderWindow() : null;
    const busyDialog: AssignedAssetJoinDialogState = {
      ...dialog,
      busy: true,
      error: null
    };
    this.resourcePopupStore.assignedAssetJoinDialogRef.set(busyDialog);
    this.syncAssignedAssetJoinCheckoutEditor(busyDialog);
    let checkoutSessionId: string | null = null;
    try {
      if (onlinePayment) {
        const session = await this.eventsService.authorizeCheckout(checkoutRequest!);
        if (!session?.id) {
          throw new Error('Unable to authorize the replacement payment.');
        }
        checkoutSessionId = session.id;
        await this.paymentAuthorization.completeCustomerAction(
          session,
          activeUser.id,
          sourceCard.id,
          providerWindow
        );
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
        await this.eventsService.updateCheckoutBasketState({
          userId: activeUser.id,
          sourceId: sourceCard.id,
          slotSourceId: null,
          checkoutState: onlinePayment ? 'pay' : 'confirmed',
          resultState: 'succeeded',
          checkoutSessionId,
          checkoutRequest
        });
      }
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
      this.closeAssignedAssetJoinDialog();
      await this.hydratePopupResourceState(context);
    } catch (error) {
      if (checkoutRequest) {
        void this.eventsService.updateCheckoutBasketState({
          userId: activeUser.id,
          sourceId: sourceCard.id,
          slotSourceId: null,
          checkoutState: onlinePayment ? 'pay' : 'confirmed',
          resultState: 'failed',
          checkoutSessionId,
          checkoutRequest
        });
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

  private scopedAssetTakeOverCheckoutRequest(
    sourceCard: ResourceAssetDTO,
    dialog: AssignedAssetJoinDialogState,
    context: ResourcePopupContext,
    activeUserId: string
  ): ActivityContracts.EventCheckoutRequest {
    const amount = Math.max(0, Number(dialog.takeOverAmount) || 0);
    const currency = `${dialog.takeOverCurrency ?? sourceCard.pricing?.currency ?? 'USD'}`.trim() || 'USD';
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
    const candidates = [settingsRoutes, cardRoutes, sourceRoutes]
      .map(routes => ActivityResourceBuilder.normalizeAssetRoutes(AppConstants.ASSET_TYPE_TRANSPORT, routes).filter(stop => stop.trim().length > 0));
    return candidates.find(routes => routes.length > 0) ?? [''];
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
      ? this.assignedRuntimeQuantityValue(reservation.booking?.quantity, settings?.quantity)
      : 0;
    const legacyReservedInventoryQuantity = reservation?.booking?.inventoryApplied === true
      ? reservedQuantity
      : 0;
    const totalQuantity = Math.max(0, remainingQuantity + legacyReservedInventoryQuantity);
    const overlappingReservedQuantity = reservation
      ? card.requests
          .filter(request => request.id !== reservation.id)
          .filter(request => this.isAvailabilityReservation(request))
          .filter(request => request.booking?.inventoryApplied !== true)
          .filter(request => this.assignedAssetRequestWindowsOverlap(reservation, request))
          .reduce((sum, request) => sum + this.assignedRuntimeQuantityValue(request.booking?.quantity), 0)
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
    const scopedRequests = this.subEventScopedAssetRequests(card, subEventId);
    const normalizedRequestId = `${requestId ?? ''}`.trim();
    if (normalizedRequestId) {
      return scopedRequests.find(request => request.id === normalizedRequestId) ?? null;
    }
    const normalizedAssignedByUserId = `${assignedByUserId ?? ''}`.trim();
    const assignedByRequest = normalizedAssignedByUserId
      ? scopedRequests.find(request =>
          (request.requestKind === 'borrow' || request.requestKind === 'manual')
          && ActivityUtils.resolveAssetRequestUserId(request, this.users) === normalizedAssignedByUserId
        ) ?? null
      : null;
    return assignedByRequest
      ?? scopedRequests.find(request => request.requestKind === 'borrow' && request.booking?.inventoryApplied === true)
      ?? scopedRequests.find(request => request.requestKind === 'manual')
      ?? null;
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

  private assignedRuntimeQuantityValue(value: unknown, fallback = 1): number {
    const parsed = Math.trunc(Number(value));
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    const fallbackValue = Math.trunc(Number(fallback));
    return Number.isFinite(fallbackValue) && fallbackValue > 0 ? fallbackValue : 1;
  }

  private assignedAssetOccupancyCapacityTotal(
    card: ResourceAssetDTO,
    settings: AppDTOs.SubEventAssignedAssetSettingsDTO | null | undefined
  ): number {
    const capacity = Math.max(0, Math.trunc(Number(card.capacityTotal) || 0));
    return capacity * this.assignedRuntimeQuantityValue(settings?.quantity);
  }

  private normalizeAssignedRuntimeQuantity(value: unknown, max: unknown, fallback = 1): number {
    const parsedMax = Math.trunc(Number(max));
    const limit = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 1;
    const parsed = Math.trunc(Number(value));
    const fallbackValue = Math.trunc(Number(fallback));
    const resolved = Number.isFinite(parsed) && parsed > 0
      ? parsed
      : (Number.isFinite(fallbackValue) && fallbackValue > 0 ? fallbackValue : 1);
    return Math.min(limit, Math.max(1, resolved));
  }

  private async saveAssignedAssetRuntimeAssignment(
    subEventId: string,
    type: AppConstants.AssetType,
    assetId: string,
    state: { quantity: number; routeEnabled: boolean; routes: readonly string[] },
    signal?: AbortSignal
  ): Promise<{ quantity: number; routeEnabled: boolean; routes: string[] }> {
    const context = this.resourcePopupStore.popupContextRef();
    const normalizedSubEventId = subEventId.trim();
    const normalizedAssetId = assetId.trim();
    if (!context || context.subEvent.id !== normalizedSubEventId || !normalizedAssetId) {
      throw new Error('Unable to save route changes.');
    }
    const nextState = this.buildPopupResourceState(context);
    if (!nextState) {
      throw new Error('Unable to save route changes.');
    }
    const normalizedRoutes = ActivityResourceBuilder.normalizeAssetRoutes(type, state.routes);
    const nextSettings = {
      ...(nextState.assetSettingsByType[type] ?? {})
    };
    const source = this.resolveSubEventAssignedAssetCard(normalizedSubEventId, type, normalizedAssetId)
      ?? this.ownedAssetCards().find(item => item.id === normalizedAssetId && item.type === type)
      ?? null;
    const currentSettings = nextSettings[normalizedAssetId];
    const quantityBounds = source
      ? this.assignedRuntimeQuantityBounds(source, normalizedSubEventId, currentSettings)
      : { quantityMax: 1, reservedQuantity: 0, reservation: null };
    const quantityMax = quantityBounds.quantityMax;
    const quantity = this.normalizeAssignedRuntimeQuantity(
      state.quantity,
      quantityMax,
      quantityBounds.reservedQuantity
    );
    const current = nextSettings[normalizedAssetId] ?? {
      capacityMin: 0,
      capacityMax: Math.max(0, source?.capacityTotal ?? 0),
      quantity,
      addedByUserId: this.activeUser().id,
      routeEnabled: false,
      routes: []
    };
    nextSettings[normalizedAssetId] = {
      ...current,
      quantity,
      routeEnabled: type === AppConstants.ASSET_TYPE_TRANSPORT && state.routeEnabled === true,
      routes: type === AppConstants.ASSET_TYPE_TRANSPORT ? normalizedRoutes : []
    };
    nextState.assetSettingsByType = {
      ...nextState.assetSettingsByType,
      [type]: nextSettings
    };
    if (
      source
      && !this.ownedAssetCards().some(item => item.id === normalizedAssetId && item.type === type)
    ) {
      nextState.fallbackAssetCardsByType = {
        ...(nextState.fallbackAssetCardsByType ?? {}),
        [type]: [
          ...(nextState.fallbackAssetCardsByType?.[type] ?? [])
            .filter(item => item.id !== normalizedAssetId),
          this.toAssetDetailDto(this.assignedFallbackAssetSnapshot(normalizedSubEventId, source))
        ]
      };
    }

    const savedState = await this.activityResourcesService.replaceSubEventResourceState(nextState, signal);
    const resolvedState = ActivityResourceBuilder.normalizeState(savedState, nextState) ?? nextState;
    this.applyPersistedPopupState(resolvedState);
    this.syncSubEventManualAssetRequests(context.subEvent, true);
    this.syncPopupSubEventMetrics({
      persistedState: resolvedState,
      assignmentQuantityUpdates: [{
        assetId: normalizedAssetId,
        type,
        subEventId: normalizedSubEventId,
        quantity
      }]
    });
    const savedSettings = resolvedState.assetSettingsByType[type]?.[normalizedAssetId] ?? null;
    return {
      quantity: this.normalizeAssignedRuntimeQuantity(savedSettings?.quantity ?? quantity, quantityMax),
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
      ? this.assignedRuntimeQuantityValue(reservation.booking.quantity)
      : 0;
    return Math.max(1, remainingQuantity + reservedQuantity);
  }

  private abortPendingAssignSaveRequest(): void {
    this.pendingAssignSaveRequestVersion += 1;
    const controller = this.pendingAssignSaveAbortController;
    this.pendingAssignSaveAbortController = null;
    controller?.abort();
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
    const pending: ResourceAssignmentRemovalRequest = {
      assetId: card.sourceAssetId,
      assetOwnerUserId: `${sourceCard.ownerUserId ?? card.assetOwnerUserId ?? ''}`.trim(),
      title: card.title
    };
    this.dialogStore.open({
      title: this.i18n.translate('confirmation.remove.named.asset').replace('{name}', pending.title),
      message: 'event.asset.remove.confirmation.title',
      cancelLabel: 'cancel',
      confirmLabel: 'remove',
      busyConfirmLabel: 'removing',
      confirmTone: 'danger',
      failureMessage: 'event.asset.remove.error',
      onConfirm: () => this.removeResourceAssignment(pending)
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

  private async removeResourceAssignment(pending: ResourceAssignmentRemovalRequest): Promise<void> {
    const context = this.resourcePopupStore.popupContextRef();
    const ownerId = `${context?.ownerId ?? ''}`.trim();
    const subEventId = `${context?.subEvent.id ?? ''}`.trim();
    if (!ownerId || !subEventId || !pending.assetOwnerUserId) {
      throw new Error('Unable to remove assignment.');
    }
    const savedState = await this.activityResourcesService.removeSubEventResourceAssignment({
      ownerId,
      subEventId,
      assetOwnerUserId: pending.assetOwnerUserId,
      assetId: pending.assetId,
      userId: this.activeUser().id
    });
    const resolvedState = ActivityResourceBuilder.normalizeState(savedState);
    if (!resolvedState) {
      throw new Error('Unable to remove assignment.');
    }
    this.applyPersistedPopupState(resolvedState);
    this.retireScopedAssetRequestsFromStore(pending.assetId, resolvedState.ownerId, resolvedState.subEventId);
    this.syncPopupSubEventMetrics({ persistAssetRequests: false, persistedState: resolvedState });
  }

  private retireScopedAssetRequestsFromStore(assetId: string, ownerId: string, subEventId: string): void {
    const normalizedAssetId = assetId.trim();
    if (!normalizedAssetId) {
      return;
    }
    const nextCards = this.ownedAssetCards().map(card => card.id === normalizedAssetId
      ? {
          ...card,
          requests: card.requests.filter(request =>
            !ActivityResourceBuilder.isSubEventScopedAssetRequest(request, subEventId, ownerId))
        }
      : card);
    this.assetStore.applyAssetCards(nextCards, { mutation: true, reloadList: false });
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
    this.abortPendingAssignSaveRequest();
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

  private subEventAssignedAssetCards(
    subEventId: string,
    type: AppConstants.AssetType,
    options: { normalizeStore?: boolean } = {}
  ): ResourceAssetDTO[] {
    return this.resolveSubEventAssignedAssetIds(subEventId, type, options)
      .map(id => this.resolveSubEventAssignedAssetCard(subEventId, type, id))
      .filter((card): card is ResourceAssetDTO => card !== null);
  }

  private getSubEventAssignedAssetSettings(
    subEventId: string,
    type: AppConstants.AssetType,
    options: { normalizeStore?: boolean } = {}
  ): Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> {
    const key = ActivityResourceBuilder.subEventAssetAssignmentKey(subEventId, type);
    const normalizeStore = options.normalizeStore !== false;
    const assignedIds = this.resolveSubEventAssignedAssetIds(subEventId, type, { normalizeStore });
    const existing = this.resourcePopupStore.assignedAssetSettingsByKey[key] ?? {};
    const next: Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> = {};
    for (const assetId of assignedIds) {
      const source = this.resolveSubEventAssignedAssetCard(subEventId, type, assetId);
      if (!source) {
        continue;
      }
      const previous = existing[assetId];
      const capacityLimit = Math.max(0, source.capacityTotal);
      const capacityMax = clampNumber(Math.trunc(previous?.capacityMax ?? capacityLimit), 0, capacityLimit);
      const capacityMin = clampNumber(Math.trunc(previous?.capacityMin ?? 0), 0, capacityMax);
      next[assetId] = {
        capacityMin,
        capacityMax,
        quantity: this.assignedRuntimeQuantityValue(previous?.quantity),
        addedByUserId: previous?.addedByUserId ?? this.activeUser().id,
        routeEnabled: previous?.routeEnabled ?? ActivityResourceBuilder.normalizeAssetRoutes(type, previous?.routes).length > 0,
        routes: ActivityResourceBuilder.normalizeAssetRoutes(type, previous?.routes)
      };
    }
    if (normalizeStore) {
      this.resourcePopupStore.assignedAssetSettingsByKey[key] = next;
    }
    return next;
  }

  private resolveSubEventAssignedAssetIds(
    subEventId: string,
    type: AppConstants.AssetType,
    options: { normalizeStore?: boolean } = {}
  ): string[] {
    const key = ActivityResourceBuilder.subEventAssetAssignmentKey(subEventId, type);
    const normalizeStore = options.normalizeStore !== false;
    const eligibleIds = [
      ...this.ownedAssetCards().filter(card => card.type === type).map(card => card.id),
      ...this.subEventFallbackAssetCards(subEventId, type).map(card => card.id)
    ];
    const eligible = new Set(eligibleIds);
    const stored = this.resourcePopupStore.assignedAssetIdsByKey[key];
    if (!stored) {
      if (normalizeStore) {
        this.resourcePopupStore.assignedAssetIdsByKey[key] = [];
      }
      return [];
    }
    const normalized = stored.filter(id => eligible.has(id));
    if (normalizeStore && normalized.length !== stored.length) {
      this.resourcePopupStore.assignedAssetIdsByKey[key] = [...normalized];
    }
    return normalized;
  }

  private resolveSubEventAssignedAssetCard(
    subEventId: string,
    type: AppConstants.AssetType,
    assetId: string
  ): ResourceAssetDTO | null {
    return this.resourcePopupStore.visibleResourceStates()
        .flatMap(state => state.fallbackAssetCardsByType?.[type] ?? [])
        .find(card => card.id === assetId && card.type === type)
      ?? this.subEventFallbackAssetCards(subEventId, type).find(card => card.id === assetId && card.type === type)
      ?? this.ownedAssetCards().find(card => card.id === assetId && card.type === type)
      ?? null;
  }

  private subEventFallbackAssetCards(
    subEventId: string,
    type: AppConstants.AssetType
  ): ResourceAssetDTO[] {
    const context = this.resourcePopupStore.popupContextRef();
    if (context?.subEvent.id !== subEventId) {
      return [];
    }
    return context.fallbackCardsByType[type] ?? [];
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
      const allowedIds = new Set([
        ...this.ownedAssetCards().filter(card => card.type === type).map(card => card.id),
        ...(fallbackCardsByType[type] ?? []).map(card => card.id)
      ]);
      const normalized = raw.filter((id, index, arr): id is string =>
        typeof id === 'string' && arr.indexOf(id) === index && allowedIds.has(id)
      );
      this.resourcePopupStore.assignedAssetIdsByKey[ActivityResourceBuilder.subEventAssetAssignmentKey(subEventId, type)] = [...normalized];
    }
  }

  private subEventAssetCapacityMetrics(
    subEvent: ContractTypes.SubEventDTO,
    type: AppConstants.AssetType,
    options: { normalizeStore?: boolean } = {}
  ): { joined: number; capacityMin: number; capacityMax: number; pending: number } {
    const context = this.resourcePopupStore.popupContextRef();
    const visibleCards = context?.subEvent.id === subEvent.id
      ? this.resourceCardsForType(context, type)
      : [];
    if (visibleCards.length > 0) {
      const memberCount = (
        card: AppDTOs.SubEventResourceCardDTO,
        status: 'accepted' | 'pending'
      ): number => {
        const memberSync = type === AppConstants.ASSET_TYPE_SUPPLIES || !card.sourceAssetId || card.sourceRequestId
          ? null
          : this.assignedAssetMembersSync(card.sourceAssetId, context);
        if (memberSync) {
          return status === 'accepted'
            ? memberSync.acceptedMembers
            : memberSync.pendingMembers;
        }
        return status === 'accepted' ? card.accepted : card.pending;
      };
      const capacityMin = visibleCards.reduce((sum, card) => (
        sum + Math.max(0, Math.trunc(Number(
          card.sourceAssetId
            ? this.visibleAssignedAssetSettings(
                subEvent.id,
                type,
                card.sourceAssetId,
                card.assetOwnerUserId
              )?.capacityMin
            : 0
        ) || 0))
      ), 0);
      const capacityMax = visibleCards.reduce((sum, card) => (
        sum + Math.max(0, Math.trunc(Number(card.capacityTotal) || 0))
      ), 0);
      return {
        joined: visibleCards.reduce((sum, card) => sum + memberCount(card, 'accepted'), 0),
        capacityMin,
        capacityMax,
        pending: visibleCards.reduce((sum, card) => sum + memberCount(card, 'pending'), 0)
      };
    }

    const cards = this.subEventAssignedAssetCards(subEvent.id, type, options);
    const settings = this.getSubEventAssignedAssetSettings(subEvent.id, type, options);
    const memberCount = (
      card: ResourceAssetDTO,
      status: 'accepted' | 'pending'
    ): number => {
      const memberSync = type === AppConstants.ASSET_TYPE_SUPPLIES
        ? null
        : this.assignedAssetMembersSync(card.id);
      if (memberSync) {
        return status === 'accepted'
          ? memberSync.acceptedMembers
          : memberSync.pendingMembers;
      }
      const managerUserId = `${settings[card.id]?.addedByUserId ?? ''}`.trim() || null;
      return status === 'accepted'
        ? this.assetAcceptedCount(card, subEvent.id, managerUserId)
        : this.assetPendingCount(card, subEvent.id, managerUserId);
    };
    const capacityMax = cards.reduce((sum, card) => sum + (settings[card.id]?.capacityMax ?? Math.max(0, card.capacityTotal)), 0);
    const capacityMin = cards.reduce((sum, card) => sum + (settings[card.id]?.capacityMin ?? 0), 0);
    const pending = cards.reduce((sum, card) => sum + memberCount(card, 'pending'), 0);
    if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
      return {
        joined: cards.reduce((sum, card) => sum + this.subEventSupplyProvidedCount(card.id, subEvent.id), 0),
        capacityMin,
        capacityMax,
        pending
      };
    }
    return {
      joined: cards.reduce((sum, card) => sum + memberCount(card, 'accepted'), 0),
      capacityMin,
      capacityMax,
      pending
    };
  }

  private syncPopupSubEventMetrics(options: boolean | {
    persistResourceState?: boolean;
    persistAssetRequests?: boolean;
    syncManualAssetRequests?: boolean;
    persistedState?: AppDTOs.ActivitySubEventResourceStateDTO | null;
    activityDelta?: number;
    assignmentQuantityUpdates?: readonly SubEventResourceAssignmentQuantityUpdate[];
  } = false): void {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return;
    }
    const persistResourceState = typeof options === 'boolean' ? options : options.persistResourceState === true;
    const persistAssetRequests = typeof options === 'boolean' ? options : options.persistAssetRequests === true;
    const syncManualAssetRequests = typeof options === 'boolean' || options.syncManualAssetRequests !== false;
    const persistedState = typeof options === 'boolean' ? null : options.persistedState ?? null;
    const activityDelta = typeof options === 'boolean' || options.activityDelta === undefined
      ? undefined
      : Math.trunc(Number(options.activityDelta) || 0);
    const assignmentQuantityUpdates = typeof options === 'boolean' ? [] : [...(options.assignmentQuantityUpdates ?? [])];
    let nextSubEvent = this.cloneSubEvent(context.subEvent);
    const cars = this.subEventAssetCapacityMetrics(nextSubEvent, AppConstants.ASSET_TYPE_TRANSPORT, { normalizeStore: false });
    const accommodation = this.subEventAssetCapacityMetrics(nextSubEvent, AppConstants.ASSET_TYPE_ACCOMMODATION, { normalizeStore: false });
    const supplies = this.subEventAssetCapacityMetrics(nextSubEvent, AppConstants.ASSET_TYPE_SUPPLIES, { normalizeStore: false });
    ActivityResourceBuilder.assignCapacityMetrics(nextSubEvent, { cars: cars, accommodation: accommodation, supplies: supplies });
    nextSubEvent = ActivityResourceBuilder.withPersistedResourceMetrics(nextSubEvent, persistedState);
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
    if (syncManualAssetRequests) {
      this.syncSubEventManualAssetRequests(nextContext.subEvent, persistAssetRequests);
    }
    if (persistResourceState) {
      this.persistPopupResourceState(nextContext);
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
    const card = this.resourceCards().find(item => (
      item.sourceAssetId === change.assetId && item.type === assetType
    )) ?? null;
    if (!card) {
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
    const assignmentSettings = this.visibleAssignedAssetSettings(
      context.subEvent.id,
      assetType,
      change.assetId,
      card.assetOwnerUserId
    );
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
    context = this.resourcePopupStore.popupContextRef()
  ): ActivityMembersSyncState | null {
    const normalizedAssetId = assetId.trim();
    const sync = normalizedAssetId
      ? this.activityStore.activityMembersSyncByOwnerId()[normalizedAssetId] ?? null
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

  private assetRequestBookingForSubEvent(
    subEvent: ContractTypes.SubEventDTO,
    quantity: number,
    ownerId: string,
    parentTitle: string
  ): AppDTOs.AssetHireRequestBookingDTO | null {
    const startAtIso = `${subEvent.startAt ?? ''}`.trim();
    const endAtIso = `${subEvent.endAt ?? ''}`.trim();
    return this.assetRequestBookingForRange(subEvent, ownerId, parentTitle, startAtIso, endAtIso, quantity);
  }

  private assetRequestBookingForRange(
    subEvent: ContractTypes.SubEventDTO,
    ownerId: string,
    parentTitle: string,
    startAtIso: string,
    endAtIso: string,
    quantity: number,
    options: {
      totalAmount?: number | null;
      currency?: string | null;
      acceptedPolicyIds?: string[];
      paymentSessionId?: string | null;
      inventoryApplied?: boolean | null;
    } = {}
  ): AppDTOs.AssetHireRequestBookingDTO | null {
    return {
      eventId: ownerId,
      eventTitle: parentTitle,
      subEventId: subEvent.id,
      subEventTitle: subEvent.name,
      slotKey: subEvent.id,
      slotLabel: subEvent.name,
      timeframe: ActivityResourceBuilder.assetRequestTimeframeLabel(startAtIso, endAtIso),
      startAtIso: startAtIso || undefined,
      endAtIso: endAtIso || undefined,
      quantity,
      totalAmount: options.totalAmount ?? null,
      currency: options.currency ?? null,
      acceptedPolicyIds: [...(options.acceptedPolicyIds ?? [])],
      paymentSessionId: options.paymentSessionId ?? null,
      inventoryApplied: options.inventoryApplied === true ? true : null
    };
  }

  private syncSubEventManualAssetRequests(subEvent: ContractTypes.SubEventDTO, persist = false): void {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return;
    }
    const activeUser = this.activeUser();
    let changed = false;
    const dirtyCards: ResourceAssetDTO[] = [];
    const nextCards = this.ownedAssetCards().map(card => {
      const nextManualRequest = this.buildManualAssignmentRequest(card, subEvent, context.ownerId, context.parentTitle, activeUser);
      const preservedRequests: AppDTOs.AssetMemberRequestDTO[] = card.requests
        .filter(request => !ActivityResourceBuilder.isSubEventManualAssignmentRequest(request, subEvent.id))
        .map(request => ({
          ...request,
          booking: request.booking
            ? {
                ...request.booking,
                acceptedPolicyIds: [...(request.booking.acceptedPolicyIds ?? [])]
              }
            : null
        }));
      if (nextManualRequest) {
        preservedRequests.unshift(nextManualRequest);
      }
      const sameRequests = preservedRequests.length === card.requests.length
        && preservedRequests.every((request, index) => ActivityResourceBuilder.assetRequestSyncSignature(request) === ActivityResourceBuilder.assetRequestSyncSignature(card.requests[index]));
      if (sameRequests) {
        return card;
      }
      changed = true;
      const nextCard = {
        ...card,
        requests: preservedRequests
      };
      dirtyCards.push(nextCard);
      return nextCard;
    });
    if (changed) {
      this.assetStore.applyAssetCards(nextCards, { mutation: persist });
      if (persist) {
        for (const dirtyCard of dirtyCards) {
          void this.persistSubEventManualAssetRequests(activeUser.id, dirtyCard);
        }
      }
    }
  }

  private async persistSubEventManualAssetRequests(
    ownerUserId: string,
    card: ResourceAssetDTO
  ): Promise<void> {
    const detail = await this.assetsService.loadOwnedAssetDetailById(ownerUserId, card.id);
    if (!detail) {
      throw new Error('The assigned asset details could not be loaded.');
    }
    await this.assetsService.saveOwnedAsset(ownerUserId, {
      ...detail,
      requests: card.requests.map(request => ({
        ...request,
        booking: request.booking
          ? {
              ...request.booking,
              acceptedPolicyIds: [...(request.booking.acceptedPolicyIds ?? [])]
            }
          : null
      }))
    });
  }

  private buildManualAssignmentRequest(
    card: ResourceAssetDTO,
    subEvent: ContractTypes.SubEventDTO,
    ownerId: string,
    parentTitle: string,
    activeUser: UserDto
  ): AppDTOs.AssetMemberRequestDTO | null {
    if (card.type === AppConstants.ASSET_TYPE_SUPPLIES) {
      const assignedSupplyIds = new Set(this.resolveSubEventAssignedAssetIds(subEvent.id, AppConstants.ASSET_TYPE_SUPPLIES));
      if (!assignedSupplyIds.has(card.id)) {
        return null;
      }
      const settings = this.getSubEventAssignedAssetSettings(subEvent.id, AppConstants.ASSET_TYPE_SUPPLIES)[card.id];
      const quantityMax = this.assignedRuntimeQuantityMax(card);
      const quantity = this.subEventSupplyProvidedCount(card.id, subEvent.id)
        || this.normalizeAssignedRuntimeQuantity(settings?.quantity, quantityMax);
      if (quantity <= 0) {
        return null;
      }
      const existing = card.requests.find(request =>
        ActivityResourceBuilder.isSubEventManualAssignmentRequest(request, subEvent.id)) ?? null;
      return this.manualAssignmentRequest(card, subEvent, ownerId, parentTitle, activeUser, existing, quantity);
    }
    if (card.type !== AppConstants.ASSET_TYPE_TRANSPORT && card.type !== AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return null;
    }
    const assignedIds = new Set(this.resolveSubEventAssignedAssetIds(subEvent.id, card.type));
    if (!assignedIds.has(card.id)) {
      return null;
    }
    const settings = this.getSubEventAssignedAssetSettings(subEvent.id, card.type)[card.id];
    const quantity = this.normalizeAssignedRuntimeQuantity(
      settings?.quantity,
      this.assignedRuntimeQuantityMax(card)
    );
    const existing = card.requests.find(request =>
      ActivityResourceBuilder.isSubEventManualAssignmentRequest(request, subEvent.id)) ?? null;
    return this.manualAssignmentRequest(card, subEvent, ownerId, parentTitle, activeUser, existing, quantity);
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
    const scopedRequests = subEventId
      ? this.assetRequestsForView(card, subEventId, ownerUserId, eventId)
      : [...card.requests];
    const requests = assetRequestId
      ? scopedRequests.filter(request => request.id === assetRequestId)
      : scopedRequests;
    void this.usersService.warmCachedUsers(requests
      .map(request => ActivityUtils.resolveAssetRequestUserId(request, this.users))
      .filter(userId => `${userId}`.trim().length > 0));
    const entries = requests.map(request => {
        const requestUserId = ActivityUtils.resolveAssetRequestUserId(request, this.users);
        const matchedUser =
          this.users.find(user => user.id === requestUserId)
          ?? this.users.find(user => user.name === request.name && user.initials === request.initials)
          ?? this.users.find(user => user.name === request.name)
          ?? null;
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
    return entries;
  }

  private createFallbackUser(userId: string): UserDto { return ActivityUtils.createFallbackUser(userId); }

  private handleOwnedAssetDeleted(cardId: string): void {
    for (const key of Object.keys(this.resourcePopupStore.supplyContributionEntriesByAssignmentKey)) {
      if (key.endsWith(`:${cardId}`)) {
        delete this.resourcePopupStore.supplyContributionEntriesByAssignmentKey[key];
      }
    }
    for (const key of Object.keys(this.resourcePopupStore.assignedAssetIdsByKey)) {
      this.resourcePopupStore.assignedAssetIdsByKey[key] = this.resourcePopupStore.assignedAssetIdsByKey[key].filter(id => id !== cardId);
    }
    for (const key of Object.keys(this.resourcePopupStore.assignedAssetSettingsByKey)) {
      if (!this.resourcePopupStore.assignedAssetSettingsByKey[key][cardId]) {
        continue;
      }
      const next = { ...this.resourcePopupStore.assignedAssetSettingsByKey[key] };
      delete next[cardId];
      this.resourcePopupStore.assignedAssetSettingsByKey[key] = next;
    }
    const supplyContext = this.resourcePopupStore.supplyPopupRef();
    if (supplyContext?.assetId === cardId) {
      this.resourcePopupStore.supplyPopupRef.set(null);
      this.resourcePopupStore.bringDialogRef.set(null);
    }
    this.syncPopupSubEventMetrics();
  }

  private cloneSubEvent(subEvent: ContractTypes.SubEventDTO): ContractTypes.SubEventDTO {
    return {
      ...subEvent,
      pricing: subEvent.pricing ? PricingBuilder.clonePricingConfig(subEvent.pricing) : undefined
    };
  }

  private cloneAsset(card: ResourceAssetDTO): ResourceAssetDTO { return AssetCardBuilder.cloneResourceCard(card); }

  private assetRouteValues(card: ResourceAssetDTO | AppDTOs.AssetDTO | null | undefined): string[] | undefined {
    return 'routes' in (card ?? {}) && Array.isArray((card as ResourceAssetDTO).routes)
      ? [...((card as ResourceAssetDTO).routes ?? [])]
      : undefined;
  }

  private toAssetDetailDto(card: ResourceAssetDTO): AppDTOs.AssetDetailDTO { return AssetCardBuilder.resourceDetail(card); }

  private cloneFallbackCards(
    fallbackCardsByType?: Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>>
  ): Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>> {
    return AssetCardBuilder.cloneFallbackCards(fallbackCardsByType);
  }

  private mergePersistedFallbackCards(
    current: Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>> | undefined,
    persisted: Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>> | undefined,
    subEventId: string
  ): Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>> {
    const next = this.cloneFallbackCards(current);
    for (const type of AppConstants.ASSET_TYPES) {
      const cards = persisted?.[type];
      if (!Array.isArray(cards) || cards.length === 0) {
        continue;
      }
      const nextById = new Map((next[type] ?? []).map(card => [card.id, this.cloneAsset(card)] as const));
      for (const card of cards) {
        nextById.set(card.id, this.assignedFallbackAssetSnapshot(subEventId, card));
      }
      next[type] = [...nextById.values()];
    }
    return next;
  }

  private persistedAssignedFallbackCards(
    context: ResourcePopupContext,
    type: AppConstants.AssetType
  ): AppDTOs.AssetDetailDTO[] {
    const assignedIds = new Set(this.resolveSubEventAssignedAssetIds(context.subEvent.id, type));
    const ownedIds = new Set(this.ownedAssetCards().filter(card => card.type === type).map(card => card.id));
    return (context.fallbackCardsByType[type] ?? [])
      .filter(card => assignedIds.has(card.id) && !ownedIds.has(card.id))
      .map(card => this.toAssetDetailDto(this.assignedFallbackAssetSnapshot(context.subEvent.id, card)));
  }

  private assignedFallbackAssetSnapshot(
    subEventId: string,
    card: ResourceAssetDTO,
    options: { clearRequests?: boolean } = {}
  ): ResourceAssetDTO {
    const nextCard = this.cloneAsset(card);
    if (options.clearRequests) {
      return {
        ...nextCard,
        requests: []
      };
    }
    return {
      ...nextCard,
      requests: nextCard.requests.filter(request => this.isSubEventScopedAssetRequest(request, subEventId))
    };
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

  private assetPendingCount(
    card: ResourceAssetDTO,
    subEventId?: string,
    managerUserId: string | null = null
  ): number {
    const requests = subEventId
      ? this.assetRequestsForView(card, subEventId, managerUserId)
      : card.requests;
    return requests
      .filter(request => request.status === 'pending')
      .length;
  }

  private assetAcceptedCount(
    card: ResourceAssetDTO,
    subEventId?: string,
    managerUserId: string | null = null
  ): number {
    const requests = subEventId
      ? this.assetRequestsForView(card, subEventId, managerUserId)
      : card.requests;
    return requests
      .filter(request => request.status === 'accepted')
      .length;
  }

  private subEventSupplyContributionEntries(subEventId: string, cardId: string): AppDTOs.SubEventSupplyContributionEntryDTO[] {
    return this.resourcePopupStore.supplyContributionEntriesByAssignmentKey[ActivityResourceBuilder.subEventSupplyAssignmentKey(subEventId, cardId)] ?? [];
  }

  private subEventSupplyProvidedCount(cardId: string, subEventId: string): number {
    return this.subEventSupplyContributionEntries(subEventId, cardId)
      .reduce((sum, entry) => sum + clampNumber(Math.trunc(entry.quantity), 0, Number.MAX_SAFE_INTEGER), 0);
  }

  private subEventDisplayName(subEvent: ContractTypes.SubEventDTO | null | undefined): string {
    return `${subEvent?.name ?? ''}`.trim();
  }

  private subEventStageLabel(subEvent: ContractTypes.SubEventDTO | null | undefined): string {
    const name = this.subEventDisplayName(subEvent);
    return name || 'Sub Event';
  }

  private isAbortError(error: unknown): boolean {
    return !!error && typeof error === 'object' && 'name' in error && (error as { name?: string }).name === 'AbortError';
  }

  private openGoogleMapsSearch(query: string): void { return ActivityUtils.openGoogleMapsSearch(query); }

  private openGoogleMapsDirections(stops: string[]): void { return ActivityUtils.openGoogleMapsDirections(stops); }
}
