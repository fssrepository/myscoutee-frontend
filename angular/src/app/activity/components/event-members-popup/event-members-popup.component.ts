import { RowViewPipe } from '../../../shared/ui/converters/row-view.pipe';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import {
  UiDateUtils,
  ImageCardComponent,
  PopupComponent,
  SmartListComponent,
  UiPollCoordinator,
  UiTaskScheduler,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type ImageCardData,
  type ImageCardMediaActionEvent,
  type ListQuery,
  type PageResult,
  type PopupActionEvent,
  type PopupModel,
  type SmartListConfig,
  type SmartListItemTemplateContext,
  type SmartListLoadPage,
  type SmartListStateChange,
  type DialogConfig,
  DialogStore
} from '@fssrepository/myscoutee-components';
import { CommunityGroupChangesStore } from '../../../shared/ui/context/stores/community/community-group-changes.store';
import { FollowingStore } from '../../../shared/ui/context/stores/activity/following.store';
import { MingleStore } from '../../../shared/ui/context/stores/activity/mingle.store';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import {
  CommonModule
} from '@angular/common';
import {
  computed,
  input,
  signal,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  HostListener,
  OnDestroy,
  TemplateRef,
  ViewChild,
  effect,
  inject
} from '@angular/core';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  from
} from 'rxjs';

import type * as AppUiTypes from '../../../shared/ui/converters/chat/popup-header.model';
import {
  AppUtils
} from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { ActivityMembersSyncState } from '../../../shared/ui';

import { ActivityMembersService, ActivityInviteCandidatesService, AssetsService, EventChatsService, EventsService, I18nService, WorkspaceUsersService } from '../../../shared/core';
import type { ActivityEventRecord } from '../../../shared/core/contracts/common/activity.interface';
import { tournamentParticipationLocked } from '../../../shared/core/common/tournament-group-count';

import {
  ActivityMemberImageCardConverter
} from '../../../shared/ui/converters';
import {
  WorkspaceProfileStore
} from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import type { ActivityMemberOwnerType, AssetType } from '../../../shared/core/common/workspace-constants';
import type { ActivityMemberOwnerRef } from '../../../shared/core/contracts/common/activity.interface';
import type * as ActivityContracts from '../../../shared/core/contracts/common/activity.interface';
import type { AssetMemberStatusChangeDTO } from '../../../shared/core/contracts/assets/asset.interface';
import type { UserMenuCounterDeltasDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import {
  ActivityStore,
  type ActivityCounters
} from '../../../shared/ui/context/stores/activity/activity.store';
import { MemberMenuStore, type ActivityMembersChangedHandler } from '../../../shared/ui/context/stores/app/member-menu.store';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { canManageScopedAssetMembers } from './scoped-asset-member-management.policy';

interface MembersSmartListFilters {
  ownerId?: string;
  pendingOnly?: boolean;
}

type MemberMenuAction =
  | 'approve'
  | 'unfollow'
  | 'remove'
  | 'leave'
  | 'disqualify'
  | 'reinstate'
  | 'grantVote'
  | 'revokeVote'
  | 'promoteAdmin'
  | 'revokeManager'
  | 'leaveAsset'
  | 'leaveScopedAsset'
  | 'takeOverAsset'
  | 'stepDownAdmin'
  | 'toggleOrganizerParticipation'
  | 'report'
  | 'involvement';

type PersistedMemberAction =
  | 'accept'
  | 'remove'
  | 'disqualify'
  | 'reinstate'
  | 'grant-vote'
  | 'revoke-vote'
  | 'promote-admin'
  | 'revoke-admin' | 'step-down-admin'
  | 'set-organizer-only'
  | 'set-participant';

type MemberMenuContext = {
  menu: 'member-action';
  member: ActivityContracts.ActivityMemberDTO;
  action: MemberMenuAction;
};

type MemberSummary = {
  viewerId: string;
  viewerEntries: ActivityContracts.ActivityMemberDTO[];
  activeMember?: ActivityContracts.ActivityMemberDTO;
  isAdmin: boolean;
  totals: { acceptedMembers: number; pendingMembers: number };
  participantCount: number;
  otherManagers: number;
  successorAdmin: ActivityContracts.ActivityMemberDTO | null;
};

type MembersSummaryState = {
  acceptedCount: number;
  pendingCount: number;
  capacityTotal: number;
};

interface MemberInvolvementPopupState {
  model: PopupModel;
  rows: Array<ActivityContracts.ActivityMemberInvolvementDTO & { icon: string; toneClass: string }>;
}

interface MemberPollIndex {
  positions: ReadonlyMap<string, number>;
  knownItems: Array<{ id: string; revision: string }>;
}

interface MemberPollPatch {
  changes: { member: ActivityContracts.ActivityMemberDTO; index: number }[];
  poll: MemberPollIndex;
}

interface ActivityMembersListPollState {
  owner: ActivityMemberOwnerRef | null;
  ownerId: string;
  eventId: string;
  subEventId: string;
  knownItems: MemberPollIndex['knownItems'];
}

@Component({
  selector: 'app-event-members-popup',
  standalone: true,
  imports: [
    RowViewPipe,
    CommonModule,
    MatIconModule,
    PopupComponent,
    SmartListComponent,
    ImageCardComponent
  ],
  templateUrl: './event-members-popup.component.html',
  styleUrls: ['./event-members-popup.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EventMembersPopupComponent implements OnDestroy {

  private readonly followingStore = inject(FollowingStore);
  private readonly followedOrganizers = signal(false);

  private static readonly DEFAULT_POPUP_Z_INDEX = 3800;

  private readonly cdr = inject(ChangeDetectorRef);
  private readonly i18n = inject(I18nService);
  private readonly dialogStore = inject(DialogStore);
  private readonly activityMembersService = inject(ActivityMembersService);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private unregisterExplanationContext: (() => void) | null = null;
  private readonly activityInviteCandidatesService = inject(ActivityInviteCandidatesService);
  private readonly assetsService = inject(AssetsService);
  private readonly chatsService = inject(EventChatsService);
  private readonly eventsService = inject(EventsService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly memberMenuStore = inject(MemberMenuStore);
  private readonly activityInviteStore = inject(ActivityInvitePopupStore);
  private readonly usersService = inject(WorkspaceUsersService);
  private readonly profileStore = inject(WorkspaceProfileStore);
  private readonly pollCoordinator = inject(UiPollCoordinator);
  private readonly membersCacheByOwnerId = new Map<string, ActivityContracts.ActivityMemberDTO[]>();
  private readonly pendingInitialMembersDelayOwnerIds = new Set<string>();
  private lastAppliedActivityMembersUpdatedMs = 0;
  private openMembersHydrationTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly mingleStore = inject(MingleStore);
  protected readonly mingleLive = signal(false);
  protected isOpen = false;
  protected ownerId = '';
  protected readonly title = signal('Members');
  protected readonly subtitle = signal('Event');
  private readonly communityOwnerUserId = signal('');
  protected summaryLabel = '0 members';
  protected readonly isSummaryVisible = signal(false);
  protected readonly pendingOnly = signal(false);
  protected readonly pendingCount = signal(0);
  protected readonly acceptedCount = signal(0);
  protected capacityTotal = 0;
  protected readonly canShowInviteButton = signal(false);
  protected memberInvolvementPopup: MemberInvolvementPopupState | null = null;
  private lookupRef: AppUiTypes.PopupHeaderLookup | null = null;

  private readonly ownerRecord = signal<ActivityEventRecord | null>(null);
  private ownerRef: ActivityMemberOwnerRef | null = null;
  private parentOwnerRef: ActivityMemberOwnerRef | null = null;
  private memberEventId = '';
  private memberSubEventId = '';
  private memberAssetRequestId = '';
  private memberResourceType: AssetType | null = null;
  private memberResourceCapacityMin = 0;
  private readonly memberAssetOwnerUserId = signal('');
  private scopedBorrowAsset = false;
  private readonly canTakeOverAssetResponsibility = signal(false);
  private readonly canManageMembers = signal(false);
  private selectedMemberCount = 0;
  private membersListReady = false;
  private pendingSummaryState: MembersSummaryState = {
    acceptedCount: 0,
    pendingCount: 0,
    capacityTotal: 0
  };
  private isLocalMembersSource = false;
  private membersChangeHandler: ActivityMembersChangedHandler | null = null;
  private contactInviteHandler: (() => void) | null = null;
  private readonly navigationParentZIndex = signal<number | null>(null);
  private takeOverAssetHandler: (() => void) | null = null;
  private suppressedOwnerSyncId: string | null = null;
  private requestedCanManageMembers = false;
  private viewOnlyMode = false;
  private memberMetricIdentity = '';
  private lastEmittedMemberMetricBucketSignature = '';

  protected membersSmartListQuery: Partial<ListQuery<MembersSmartListFilters>> = {};

  readonly parentZIndex = input<number | null>(null);

  @ViewChild('membersSmartList')
  private membersSmartList?: SmartListComponent<ActivityContracts.ActivityMemberDTO, MembersSmartListFilters>;

  protected membersItemTemplateRef?: TemplateRef<SmartListItemTemplateContext<ActivityContracts.ActivityMemberDTO, MembersSmartListFilters>>;

  @ViewChild('memberItemTemplate', { read: TemplateRef })
  protected set membersItemTemplate(
    value: TemplateRef<SmartListItemTemplateContext<ActivityContracts.ActivityMemberDTO, MembersSmartListFilters>> | undefined
  ) {
    this.membersItemTemplateRef = value;
    this.cdr.markForCheck();
  }

  protected readonly membersSmartListConfig: SmartListConfig<ActivityContracts.ActivityMemberDTO, MembersSmartListFilters> = {
    pageSize: 16,
    defaultView: 'list',
    headerProgress: {
      enabled: true,
      state: () => this.runtimeStore.isDataSourceAvailable() ? 'active' : 'inactive'
    },
    showStickyHeader: false,
    showGroupMarker: () => false,
    emptyLabel: 'members.empty.title',
    emptyDescription: 'members.empty.description',
    listLayout: 'card-grid',
    desktopColumns: 4,
    mobileColumns: 2,
    minColumnWidth: '280px',
    trackBy: (_index, member) => member.id
  };

  protected readonly membersSmartListLoadPage: SmartListLoadPage<ActivityContracts.ActivityMemberDTO, MembersSmartListFilters> =
    query => from(this.loadMembersPage(query));
  private readonly membersListPollScheduler = new UiTaskScheduler<ActivityMembersListPollState>({
    intervalMs: () => this.shouldPollMembersList() ? this.activityMembersService.pollIntervalMs() : 0,
    state: () => this.membersListPollState(),
    task: ({ state, signal }) => this.pollMembersList(state, signal),
    pollCoordinator: this.pollCoordinator,
    pollPriority: 'foreground'
  });

  private readonly communityChanges = inject(CommunityGroupChangesStore);
  private readonly communityUnderReview = signal(false);
  constructor() {
    effect(() => {
      const change = this.communityChanges.change();
      if (!this.isOpen || this.ownerRef?.ownerType !== 'community' || change?.group.id !== this.ownerId) return;
      this.communityOwnerUserId.set(change.group.ownerUserId);
      this.communityUnderReview.set(change.group.lifecycleStatus === 'under-review');
      if (change.group.lifecycleStatus === 'deleted' || !change.group.membershipStatus) this.closeMembersPopup();
      else this.syncCanManageMembers();
      this.cdr.markForCheck();
    });
    effect(() => {
      const state = this.mingleStore.state();
      if (!this.isOpen || !this.mingleLive() || state?.eventId !== this.memberEventId) return;
      const table = state.tables.find(item => item.tableNumber === state.tableNumber);
      const expectedOwnerId = table?.memberOwnerId ?? state.eventId;
      if (this.ownerId !== expectedOwnerId && state.status !== 'COMPLETED') {
        void this.mingleStore.openCurrentTable(state.eventId);
      }
      this.cdr.markForCheck();
    });
    effect(() => {
      const request = this.memberMenuStore.activitiesNavigationRequest();
      if (!request || (request.type !== 'members' && request.type !== 'eventEditorMembers')) {
        return;
      }
      this.memberMenuStore.clearActivitiesNavigationRequest();
      this.setMingleLive(request.type === 'members' && request.mingleLive === true);
      if (request.type === 'members') {
        this.openMembersPopup(request.ownerId, {
          snapshotOnly: request.snapshotOnly,
          parentZIndex: request.parentZIndex,
          followedOrganizers: request.followedOrganizers,
          ownerUserId: request.ownerUserId,
          communityUnderReview: request.communityUnderReview,
          ownerType: request.ownerType ?? 'event',
          parentOwnerId: request.parentOwnerId,
          parentOwnerType: request.parentOwnerType,
          eventId: request.eventId,
          subEventId: request.subEventId,
          assetRequestId: request.assetRequestId,
          resourceType: request.resourceType,
          assetOwnerUserId: request.assetOwnerUserId,
          scopedBorrowAsset: request.scopedBorrowAsset,
          canTakeOverAsset: request.canTakeOverAsset,
          subtitle: request.subtitle,
          canManage: request.canManage,
          viewOnly: request.viewOnly,
          acceptedMembers: request.acceptedMembers,
          pendingMembers: request.pendingMembers,
          capacityMin: request.capacityMin,
          capacityTotal: request.capacityTotal,
          metricIdentity: request.metricIdentity,
          initialMembers: request.members,
          lookup: request.lookup,
          onMembersChanged: request.onMembersChanged,
          onTakeOverAsset: request.onTakeOverAsset,
          onInvite: request.onInvite
        });
        return;
      }
      this.openMembersPopup(request.ownerId, {
        subtitle: request.title,
        canManage: request.canManage === true,
        ownerType: 'event'
      });
    });

    effect(() => {
      const sync = this.activityStore.activityMembersSync();
      if (!sync || sync.updatedMs <= this.lastAppliedActivityMembersUpdatedMs) {
        return;
      }
      this.lastAppliedActivityMembersUpdatedMs = sync.updatedMs;
      this.applyActivityMembersSync(sync);
    });
    effect(() => {
      const sync = this.memberMenuStore.chatMembersSync();
      if (!sync || !this.isOpen || this.lookupRef?.type !== 'chat'
        || this.ownerId !== sync.chatId || this.activeUserId() !== sync.userId) return;
      this.applyCommittedMembers(sync.members, this.currentOwnerMembers());
    });
  }

  ngOnDestroy(): void {
    if (this.isOpen) this.closeMembersPopup();
    else this.setMingleLive(false);
    this.membersListPollScheduler.destroy();
  }

  private setMingleLive(live: boolean): void {
    if (this.mingleLive() && !live) this.mingleStore.closeLiveView();
    this.mingleLive.set(live);
  }

  protected readonly membersPopupZIndex = computed<number>(() => {
    if (this.followedOrganizers()) return 10120;
    const parentZIndex = Math.trunc(Number(this.navigationParentZIndex() ?? this.parentZIndex()) || 0);
    if (parentZIndex <= 0) {
      return EventMembersPopupComponent.DEFAULT_POPUP_Z_INDEX;
    }
    return Math.max(EventMembersPopupComponent.DEFAULT_POPUP_Z_INDEX, parentZIndex + 100);
  });

  protected readonly popupModel = computed(() => this.membersPopupModel());

  private membersPopupModel(): PopupModel {
    return {
      title: this.title(),
      subtitle: this.subtitle(),
      translateSubtitle: this.followedOrganizers(),
      ariaLabel: this.title(),
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerBadge: this.mingleLive() ? this.mingleStore.countdown() : (this.isSummaryVisible() ? this.localizedSummaryLabel() : null),
      headerBadgeTone: this.mingleLive() && ['BREAK', 'PAUSED'].includes(this.mingleStore.state()?.status ?? '')
        ? 'warning' : 'neutral',
      translateHeaderBadge: false,
      toolbarControls: [
        ...(this.canShowInviteButton() ? [{
          id: 'invite',
          align: 'end' as const,
          icon: 'person_add',
          label: 'invite',
          ariaLabel: 'contacts.invite.aria',
          palette: 'blue' as const,
          compactOnMobile: false
        }] : []),
        ...(!this.followedOrganizers() && (!this.mingleLive() || this.canManageMembers()) ? [{
          id: 'pending-only',
          kind: 'menu' as const,
          menuKind: 'inline' as const,
          align: 'end' as const,
          closeOnSelect: false,
          items: [{
            id: 'pending-only', kind: 'toggle' as const, layout: 'pill' as const,
            icon: 'pending_actions', label: 'pending.only',
            ariaLabel: this.pendingOnly() ? 'show.all.members' : 'show.pending.members.only',
            palette: 'rose' as const, checked: this.pendingOnly(),
            showToggleIndicator: true, closeOnSelect: false,
            counter: this.pendingCount() > 0 ? this.pendingCount() : null, counterTone: 'alert' as const
          }]
        }] : [])
      ],
      onClose: event => this.closeMembersPopup(event),
      onAction: event => this.onMembersPopupAction(event),
      onMenuSelect: event => {
        if (event.itemSelect.id === 'pending-only') this.togglePendingOnly(event.itemSelect.sourceEvent);
      }
    };
  }

  private onMembersPopupAction(event: PopupActionEvent): void {
    if (event.action.id === 'invite') {
      this.handleInvite(event.sourceEvent);
      return;
    }
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscapePressed(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (!this.isOpen || keyboardEvent.defaultPrevented || this.isSuspendedForAssetInvite()) {
      return;
    }
    if (this.dialogStore.dialog()) {
      return;
    }
    keyboardEvent.preventDefault();
    keyboardEvent.stopPropagation();
    if (this.memberInvolvementPopup) {
      this.closeMemberInvolvementPopup();
      return;
    }
    if (this.membersSmartList?.menuOpen() ?? false) {
      this.membersSmartList?.closeMenu();
      this.cdr.markForCheck();
      return;
    }
    this.closeMembersPopup();
  }

  protected onMembersSmartListStateChange(
    change: SmartListStateChange<ActivityContracts.ActivityMemberDTO, MembersSmartListFilters>
  ): void {
    this.selectedMemberCount = change.items.length;
    if (!change.initialLoading) {
      const becameReady = !this.membersListReady;
      this.membersListReady = true;
      this.flushPendingSummary();
      if (becameReady && this.shouldPollMembersList()) {
        this.membersListPollScheduler.restart();
      }
    }
    this.cdr.markForCheck();
  }

  protected togglePendingOnly(event: Event): void {
    event.stopPropagation();
    if (!this.ownerId) {
      return;
    }
    this.pendingOnly.set(!this.pendingOnly());
    this.membersSmartList?.closeMenu();
    this.syncMembersSmartListQuery();
    this.cdr.markForCheck();
  }

  protected closeMembersPopup(event?: Event): void {
    event?.stopPropagation();
    if (this.openMembersHydrationTimer) {
      clearTimeout(this.openMembersHydrationTimer);
      this.openMembersHydrationTimer = null;
    }
    this.clearMembersCache();
    this.membersListPollScheduler.stop({ abort: true });
    this.isOpen = false;
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
    this.setMingleLive(false);
    this.ownerId = '';
    this.ownerRef = null;
    this.parentOwnerRef = null;
    this.memberEventId = '';
    this.memberSubEventId = '';
    this.memberAssetRequestId = '';
    this.memberResourceType = null;
    this.memberResourceCapacityMin = 0;
    this.memberAssetOwnerUserId.set('');
    this.scopedBorrowAsset = false;
    this.canTakeOverAssetResponsibility.set(false);
    this.lookupRef = null;
    this.ownerRecord.set(null);
    this.membersSmartList?.closeMenu();
    this.pendingOnly.set(false);
    this.canManageMembers.set(false);
    this.canShowInviteButton.set(false);
    this.memberInvolvementPopup = null;
    this.isLocalMembersSource = false;
    this.membersChangeHandler = null;
    this.takeOverAssetHandler = null;
    this.contactInviteHandler = null;
    this.suppressedOwnerSyncId = null;
    this.requestedCanManageMembers = false;
    this.viewOnlyMode = false;
    this.subtitle.set(this.i18n.translate('event'));
    this.resetSummaryState();
    this.selectedMemberCount = 0;
    this.membersListReady = false;
    this.membersSmartListQuery = {};
    this.cdr.markForCheck();
  }

  protected handleInvite(event: Event): void {
    event.stopPropagation();
    if (!this.canShowInviteButton()) {
      return;
    }
    if (this.contactInviteHandler) { this.contactInviteHandler(); return; }
    const owner = this.ownerRef;
    const actor = this.activeUserId();
    if (!owner) return;
    this.activityInviteStore.openActivityInvitePopup({
      ownerId: this.ownerId,
      ownerType: owner.ownerType,
      parentOwner: this.parentOwnerRef,
      title: this.subtitle(),
      onApply: selectedCandidates => this.applyInvites(owner, actor, selectedCandidates),
      closeOwnerPopupOnClose: false
    });
  }

  protected isSuspendedForAssetInvite(): boolean {
    const invitePopup = this.activityInviteStore.activityInvitePopup();
    return !!invitePopup && invitePopup.ownerId === this.ownerId;
  }

  protected isActionMenuOpen(entry: ActivityContracts.ActivityMemberDTO): boolean {
    return this.membersSmartList?.isMenuOpen(this.memberActionMenuId(entry)) ?? false;
  }

  protected memberActionMenuId(entry: ActivityContracts.ActivityMemberDTO): string {
    return `activity-member:${entry.id}`;
  }

  protected memberActionMenuPalette(entry: ActivityContracts.ActivityMemberDTO): AppMenuPalette {
    if (entry.status === 'disqualified') {
      return 'danger';
    }
    if (this.canApproveMember(entry)) {
      return 'warning';
    }
    return 'blue';
  }

  protected memberActionMenuItems(entry: ActivityContracts.ActivityMemberDTO): readonly AppMenuItem<string, MemberMenuContext>[] {
    if (this.followedOrganizers()) return [{ id: 'unfollow-organizer', label: 'event.following.unfollow',
      icon: 'remove_circle_outline', palette: 'cyan', surface: 'tinted', context: { menu: 'member-action', member: entry, action: 'unfollow' } }];
    const items: AppMenuItem<string, MemberMenuContext>[] = [];
    if (this.canLeaveScopedAssetBorrower(entry)) {
      items.push({
        id: `member-action-leave-scoped-asset-${entry.id}`,
        label: 'leave.resource',
        icon: 'logout',
        palette: 'danger',
        context: { menu: 'member-action', member: entry, action: 'leaveScopedAsset' }
      });
    }
    if (this.canShowMemberInvolvement(entry)) {
      items.push({
        id: `member-action-involvement-${entry.id}`,
        label: 'event.participation',
        icon: 'assignment_ind',
        palette: 'teal',
        context: { menu: 'member-action', member: entry, action: 'involvement' }
      });
    }
    if (this.canToggleOrganizerParticipation(entry)) {
      items.push({
        id: `member-action-organizer-participation-${entry.id}`,
        label: entry.organizerOnly === true ? 'members.participation.include.action' : 'groups.organizer.only',
        icon: entry.organizerOnly === true ? 'person' : 'person_off',
        palette: entry.organizerOnly === true ? 'success' : 'warning',
        context: { menu: 'member-action', member: entry, action: 'toggleOrganizerParticipation' }
      });
    }
    if (this.canManageVoting(entry)) {
      const revoke = entry.votingEligible === true;
      items.push({ id: `member-vote-${entry.id}`, label: revoke ? 'groups.voting.revoke' : 'groups.voting.grant',
        icon: revoke ? 'do_not_disturb_on' : 'how_to_vote', palette: revoke ? 'warning' : 'violet', surface: 'tinted',
        context: { menu: 'member-action', member: entry, action: revoke ? 'revokeVote' : 'grantVote' } });
    }
    if (this.canPromoteAdmin(entry)) {
      items.push({
        id: `member-action-promote-admin-${entry.id}`,
        label: this.ownerRef?.ownerType === 'asset' ? 'members.manager.promote.action' : 'members.admin.promote.action',
        icon: 'admin_panel_settings',
        palette: 'blue',
        context: { menu: 'member-action', member: entry, action: 'promoteAdmin' }
      });
    }
    if (this.canRevokeAssetManager(entry)) {
      items.push({
        id: `member-action-revoke-manager-${entry.id}`,
        label: this.ownerRef?.ownerType === 'community' ? 'groups.admin.revoke' : 'members.manager.revoke.action',
        icon: 'person_remove',
        palette: 'warning',
        context: { menu: 'member-action', member: entry, action: 'revokeManager' }
      });
    }
    if (this.canLeaveAssetOwner(entry)) {
      items.push({
        id: `member-action-leave-asset-${entry.id}`,
        label: 'asset.leave.action',
        icon: 'logout',
        palette: 'danger',
        context: { menu: 'member-action', member: entry, action: 'leaveAsset' }
      });
    }
    if (this.canTakeOverAsset(entry)) {
      items.push({
        id: `member-action-take-over-asset-${entry.id}`,
        label: 'take.over',
        icon: 'verified_user',
        palette: 'warning',
        context: { menu: 'member-action', member: entry, action: 'takeOverAsset' }
      });
    }
    if (this.canStepDownAdmin(entry)) {
      const managerRole = this.managerRoleLabel(entry);
      items.push({
        id: `member-action-step-down-admin-${entry.id}`,
        label: `Step down as ${managerRole}`,
        icon: 'person',
        palette: 'warning',
        context: { menu: 'member-action', member: entry, action: 'stepDownAdmin' }
      });
    }
    if (this.canLeaveEvent(entry)) {
      items.push({
        id: `member-action-leave-${entry.id}`,
        label: 'event.leave.action',
        icon: 'logout',
        palette: 'danger',
        context: { menu: 'member-action', member: entry, action: 'leave' }
      });
    }
    if (this.canApproveMember(entry)) {
      items.push({
        id: `member-action-approve-${entry.id}`,
        label: 'contact.chat.approve',
        icon: 'check_circle',
        palette: 'success',
        context: { menu: 'member-action', member: entry, action: 'approve' }
      });
    }
    if (this.canDeleteMember(entry)) {
      items.push({
        id: `member-action-remove-${entry.id}`,
        label: this.deleteLabel(entry),
        icon: this.isSelfManagedLeave(entry) ? 'logout' : 'delete',
        palette: 'danger',
        context: { menu: 'member-action', member: entry, action: 'remove' }
      });
    }
    if (this.canDisqualifyMember(entry)) {
      items.push({
        id: `member-action-disqualify-${entry.id}`,
        label: 'Disqualify',
        icon: 'gavel',
        palette: 'danger',
        context: { menu: 'member-action', member: entry, action: 'disqualify' }
      });
    }
    if (this.canReinstateMember(entry)) {
      items.push({
        id: `member-action-reinstate-${entry.id}`,
        label: 'Reinstate',
        icon: 'undo',
        palette: 'success',
        context: { menu: 'member-action', member: entry, action: 'reinstate' }
      });
    }
    if (this.canReportMember(entry)) {
      items.push({
        id: `member-action-report-${entry.id}`,
        label: 'Report user',
        icon: 'flag',
        palette: 'warning',
        context: { menu: 'member-action', member: entry, action: 'report' }
      });
    }
    return items.map(item => ({ ...item, surface: 'tinted' as const, guideId: `member-${item.context?.action}` }));
  }

  protected onMemberActionMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const context = event.context as MemberMenuContext | undefined;
    if (context?.menu !== 'member-action') {
      return;
    }
    switch (context.action) {
      case 'unfollow': {
        const ownerId = this.ownerId;
        this.followingStore.confirmChange(context.member.userId, context.member.name, false, () => {
          if (!this.followedOrganizers() || this.ownerId !== ownerId) return;
          const previous = this.currentOwnerMembers();
          this.applyCommittedMembers(previous.filter(member => member.userId !== context.member.userId), previous);
        });
        break;
      }
      case 'involvement':
        this.openMemberInvolvementPopup(context.member, event.sourceEvent);
        break;
      case 'approve':
        this.approveMember(context.member, event);
        break;
      case 'remove':
        this.requestRemoveMember(context.member, event);
        break;
      case 'leave':
        this.requestLeaveEvent(context.member, event);
        break;
      case 'disqualify':
        this.requestDisqualifyMember(context.member, event);
        break;
      case 'reinstate':
        this.requestReinstateMember(context.member, event);
        break;
      case 'grantVote': case 'revokeVote':
        this.requestVotingRight(context.member, context.action === 'grantVote', event);
        break;
      case 'promoteAdmin':
        this.requestPromoteAdmin(context.member, event);
        break;
      case 'revokeManager':
        this.requestRevokeAssetManager(context.member, event);
        break;
      case 'leaveAsset':
        this.requestLeaveAssetOwner(context.member, event);
        break;
      case 'leaveScopedAsset':
        this.requestLeaveScopedAsset(context.member, event);
        break;
      case 'takeOverAsset':
        this.requestTakeOverAsset(context.member, event);
        break;
      case 'stepDownAdmin':
        this.requestStepDownAdmin(context.member, event);
        break;
      case 'toggleOrganizerParticipation':
        this.requestToggleOrganizerParticipation(context.member, event);
        break;
      case 'report':
        this.reportMember(context.member, event.sourceEvent);
        break;
    }
  }

  // Each opening creates a distinct owner reference, including when another stage uses the same asset.
  private isCurrentMembership(owner: ActivityMemberOwnerRef, actor: string): boolean {
    return this.ownerRef === owner && this.activeUserId() === actor;
  }

  private openMemberDialog(
    event: AppMenuItemSelectEvent,
    dialog: Omit<DialogConfig, 'onConfirm'> & { onConfirm: (owner: ActivityMemberOwnerRef, actor: string) => Promise<void> }
  ): void {
    const owner = this.ownerRef;
    const actor = this.activeUserId();
    if (!owner || !actor) return;
    this.membersSmartList?.closeMenu();
    this.dialogStore.open({
      ...dialog,
      cancelLabel: 'cancel',
      confirmPalette: event.item.palette,
      onConfirm: async () => {
        await this.waitForMemberActionRender();
        if (this.isCurrentMembership(owner, actor)) await dialog.onConfirm(owner, actor);
      }
    });
  }

  protected approveMember(entry: ActivityContracts.ActivityMemberDTO, event: AppMenuItemSelectEvent): void {
    event.sourceEvent.stopPropagation();
    if (!this.canApproveMember(entry)) {
      return;
    }
    this.cdr.markForCheck();
    this.openMemberDialog(event, {
      title: 'confirmation.approve.request',
      message: `Approve ${entry.name} for this ${this.ownerScopeLabel()}?`,
      confirmLabel: 'contact.chat.approve',
      busyConfirmLabel: 'Approving...',
      confirmTone: 'accent',
      failureMessage: 'members.request.approve.error',
      onConfirm: (owner, actor) => this.confirmMemberAction(owner, actor, entry, 'accept')
    });
  }

  protected requestRemoveMember(entry: ActivityContracts.ActivityMemberDTO, event: AppMenuItemSelectEvent): void {
    event.sourceEvent.stopPropagation();
    if (!this.canDeleteMember(entry)) {
      return;
    }
    this.cdr.markForCheck();
    this.openMemberDialog(event, {
      ...this.memberRemovalDialog(entry),
      confirmTone: 'danger',
      onConfirm: (owner, actor) => this.confirmMemberAction(owner, actor, entry, 'remove')
    });
  }

  protected requestLeaveEvent(entry: ActivityContracts.ActivityMemberDTO, event: AppMenuItemSelectEvent): void {
    event.sourceEvent.stopPropagation();
    if (!this.canLeaveEvent(entry)) {
      return;
    }
    const successor = this.memberSummary(this.currentOwnerMembers()).successorAdmin;
    const leavingAsAdmin = entry.role === 'Admin'
      || entry.userId === this.eventOwnerUserId();
    const ownershipTransferMessage = entry.userId === this.eventOwnerUserId() && successor
      ? ` Ownership will be transferred to ${successor.name}.`
      : '';
    this.cdr.markForCheck();
    this.openMemberDialog(event, {
      title: 'confirmation.leave.event',
      message: leavingAsAdmin
        ? `You will leave this event and lose access to its admin tools.${ownershipTransferMessage}`
        : 'event.leave.confirmation.description',
      confirmLabel: 'event.leave.action',
      busyConfirmLabel: 'Leaving...',
      confirmTone: 'danger',
      failureMessage: leavingAsAdmin
        ? 'event.leave.admin.required.error'
        : 'event.leave.error',
      onConfirm: (owner, actor) => this.confirmLeaveEvent(owner, actor, entry, successor)
    });
  }

  protected requestDisqualifyMember(entry: ActivityContracts.ActivityMemberDTO, event: AppMenuItemSelectEvent): void {
    event.sourceEvent.stopPropagation();
    if (!this.canDisqualifyMember(entry)) {
      return;
    }
    this.cdr.markForCheck();
    this.openMemberDialog(event, {
      title: 'confirmation.disqualify.member',
      message: `Disqualify ${entry.name} from this ${this.ownerScopeLabel()}?`,
      confirmLabel: 'Disqualify',
      busyConfirmLabel: 'Disqualifying...',
      confirmTone: 'danger',
      failureMessage: 'members.disqualify.error',
      onConfirm: (owner, actor) => this.confirmMemberAction(owner, actor, entry, 'disqualify')
    });
  }

  protected requestReinstateMember(entry: ActivityContracts.ActivityMemberDTO, event: AppMenuItemSelectEvent): void {
    event.sourceEvent.stopPropagation();
    if (!this.canReinstateMember(entry)) {
      return;
    }
    this.cdr.markForCheck();
    this.openMemberDialog(event, {
      title: 'confirmation.reinstate.member',
      message: `Reinstate ${entry.name} to this ${this.ownerScopeLabel()}?`,
      confirmLabel: 'Reinstate',
      busyConfirmLabel: 'Reinstating...',
      confirmTone: 'accent',
      failureMessage: 'members.reinstate.error',
      onConfirm: (owner, actor) => this.confirmMemberAction(owner, actor, entry, 'reinstate')
    });
  }

  protected requestPromoteAdmin(entry: ActivityContracts.ActivityMemberDTO, event: AppMenuItemSelectEvent): void {
    event.sourceEvent.stopPropagation();
    if (!this.canPromoteAdmin(entry)) {
      return;
    }
    const assetManagerPromotion = this.ownerRef?.ownerType === 'asset';
    this.openMemberDialog(event, {
      title: assetManagerPromotion ? 'members.manager.promote.confirmation.title' : 'confirmation.promote.member.to.admin',
      message: assetManagerPromotion
        ? `${entry.name} will be able to manage this Asset and appoint other Asset Managers.`
        : this.ownerRef?.ownerType === 'community' ? this.i18n.translateParams('groups.admin.promote.message', { name: entry.name }) : `${entry.name} will be able to manage this event and invite or approve members.`,
      confirmLabel: assetManagerPromotion ? 'members.manager.promote.action' : 'Promote',
      busyConfirmLabel: 'asset.requests.promoting',
      confirmTone: 'accent',
      failureMessage: 'members.promote.error',
      onConfirm: (owner, actor) => assetManagerPromotion
        ? this.changeAssetManager(owner, actor, entry, true)
        : this.confirmMemberAction(owner, actor, entry, 'promote-admin')
    });
  }

  protected requestStepDownAdmin(entry: ActivityContracts.ActivityMemberDTO, event: AppMenuItemSelectEvent): void {
    event.sourceEvent.stopPropagation();
    if (!this.canStepDownAdmin(entry)) {
      return;
    }
    const scope = this.ownerScopeLabel();
    const managerRole = this.managerRoleLabel(entry);
    this.openMemberDialog(event, {
      title: `Step down as ${managerRole}?`,
      message: `You will remain a member, but will no longer be able to manage this ${scope}.`,
      confirmLabel: 'members.admin.resign.action',
      busyConfirmLabel: 'Stepping down...',
      confirmTone: 'warning',
      failureMessage: `Unable to step down as ${managerRole}.`,
      onConfirm: (owner, actor) => this.confirmMemberAction(owner, actor, entry, 'step-down-admin')
    });
  }

  protected requestToggleOrganizerParticipation(
    entry: ActivityContracts.ActivityMemberDTO,
    event: AppMenuItemSelectEvent
  ): void {
    event.sourceEvent.stopPropagation();
    if (!this.canToggleOrganizerParticipation(entry)) {
      return;
    }
    const setAsParticipant = entry.organizerOnly === true;
    this.openMemberDialog(event, {
      title: setAsParticipant ? 'confirmation.count.as.participant' : 'confirmation.organizer.only',
      message: setAsParticipant
        ? 'members.participation.include.description'
        : 'members.participation.exclude.description',
      confirmLabel: setAsParticipant ? 'members.participation.include.action' : 'groups.organizer.only',
      busyConfirmLabel: 'saving',
      confirmTone: setAsParticipant ? 'accent' : 'warning',
      failureMessage: 'members.participation.update.error',
      onConfirm: (owner, actor) => this.confirmMemberAction(
        owner, actor, entry,
        setAsParticipant ? 'set-participant' : 'set-organizer-only'
      )
    });
  }

  protected requestRevokeAssetManager(entry: ActivityContracts.ActivityMemberDTO, event: AppMenuItemSelectEvent): void {
    event.sourceEvent.stopPropagation();
    if (!this.canRevokeAssetManager(entry)) {
      return;
    }
    this.openMemberDialog(event, {
      title: this.ownerRef?.ownerType === 'community' ? 'groups.admin.revoke.title' : 'confirmation.revoke.asset.manager',
      message: this.ownerRef?.ownerType === 'community' ? this.i18n.translateParams('groups.admin.revoke.message', { name: entry.name }) : `${entry.name} will remain an Asset Member but will no longer be able to manage this Asset.`,
      confirmLabel: this.ownerRef?.ownerType === 'community' ? 'groups.admin.revoke' : 'members.manager.revoke.action',
      busyConfirmLabel: 'Revoking...',
      confirmTone: 'warning',
      failureMessage: 'members.manager.revoke.error',
      onConfirm: (owner, actor) => this.ownerRef?.ownerType === 'community' ? this.confirmMemberAction(owner, actor, entry, 'revoke-admin') : this.changeAssetManager(owner, actor, entry, false)
    });
  }

  protected requestLeaveAssetOwner(entry: ActivityContracts.ActivityMemberDTO, event: AppMenuItemSelectEvent): void {
    event.sourceEvent.stopPropagation();
    if (!this.canLeaveAssetOwner(entry)) {
      return;
    }
    this.cdr.markForCheck();
    this.openMemberDialog(event, {
      title: 'confirmation.leave.asset',
      message: 'asset.owner.leave.confirmation.description',
      confirmLabel: 'asset.leave.action',
      busyConfirmLabel: 'Leaving...',
      confirmTone: 'danger',
      failureMessage: 'asset.owner.leave.error',
      onConfirm: (owner, actor) => this.changeAssetOwnership(owner, actor, false)
    });
  }

  protected requestLeaveScopedAsset(entry: ActivityContracts.ActivityMemberDTO, event: AppMenuItemSelectEvent): void {
    event.sourceEvent.stopPropagation();
    if (!this.canLeaveScopedAssetBorrower(entry)) {
      return;
    }
    this.cdr.markForCheck();
    this.openMemberDialog(event, {
      title: 'confirmation.leave.asset',
      message: 'asset.borrowed.leave.confirmation.description',
      confirmLabel: 'leave.resource',
      busyConfirmLabel: 'Leaving...',
      confirmTone: 'danger',
      failureMessage: 'asset.owner.leave.error',
      onConfirm: (owner, actor) => this.confirmLeaveScopedAsset(owner, actor)
    });
  }

  protected requestTakeOverAsset(entry: ActivityContracts.ActivityMemberDTO, event: AppMenuItemSelectEvent): void {
    event.sourceEvent.stopPropagation();
    if (!this.canTakeOverAsset(entry)) {
      return;
    }
    this.cdr.markForCheck();
    if (this.scopedBorrowAsset && this.takeOverAssetHandler) {
      const handler = this.takeOverAssetHandler;
      this.closeMembersPopup();
      handler();
      return;
    }
    this.openMemberDialog(event, {
      title: 'take.over.asset.question',
      message: 'asset.manager.takeover.confirmation.description',
      confirmLabel: 'take.over',
      busyConfirmLabel: 'taking.over',
      confirmTone: 'warning',
      failureMessage: 'asset.manager.takeover.error',
      onConfirm: (owner, actor) => this.changeAssetOwnership(owner, actor, true)
    });
  }

  protected reportMember(entry: ActivityContracts.ActivityMemberDTO, event: Event): void {
    event.stopPropagation();
    if (!this.canReportMember(entry)) {
      return;
    }
    this.membersSmartList?.closeMenu();
    this.profileStore.openReportUserPopup({
      targetUserId: entry.userId,
      targetName: entry.name,
      memberEntryId: entry.id,
      eventId: this.ownerId,
      eventTitle: this.ownerRecord()?.title?.trim() || this.subtitle().trim() || 'Event',
      eventStartAtIso: this.ownerRecord()?.startAtIso ?? null,
      eventTimeframe: this.ownerRecord()?.timeframe ?? null,
      ownerType: this.ownerRef?.ownerType ?? 'event'
    });
    this.cdr.markForCheck();
  }

  protected canShowMemberInvolvement(entry: ActivityContracts.ActivityMemberDTO): boolean {
    return Array.isArray(entry.involvements) && entry.involvements.length > 0;
  }

  protected openMemberInvolvementPopup(entry: ActivityContracts.ActivityMemberDTO, event: Event): void {
    event.stopPropagation();
    if (!entry.involvements?.length) {
      return;
    }
    this.membersSmartList?.closeMenu();
    this.memberInvolvementPopup = {
      model: {
        title: 'event.participation',
        subtitle: `${entry.name ?? ''}`.trim() || 'Member',
        size: 'small',
        closeOnBackdrop: true,
        backdropTone: 'dim',
        onClose: event => this.closeMemberInvolvementPopup(event)
      },
      rows: entry.involvements.map(row => ({
        ...row,
        icon: this.memberInvolvementIcon(row),
        toneClass: this.memberInvolvementToneClass(row)
      }))
    };
    this.cdr.markForCheck();
  }

  protected closeMemberInvolvementPopup(event?: Event): void {
    event?.stopPropagation();
    this.memberInvolvementPopup = null;
    this.cdr.markForCheck();
  }

  protected readonly memberInvolvementPopupZIndex = computed(() => this.membersPopupZIndex() + 40);

  private memberInvolvementIcon(entry: ActivityContracts.ActivityMemberInvolvementDTO): string {
    switch (entry.ownerType) {
      case 'chat': return 'chat';
      case 'case': return 'view_kanban';
      case 'event':
        return 'event';
      case 'subEvent':
        return 'view_agenda';
      case 'community':
      case 'group':
        return 'groups';
      case 'asset':
        return 'inventory_2';
    }
  }

  private memberInvolvementToneClass(entry: ActivityContracts.ActivityMemberInvolvementDTO): string {
    if (entry.status === 'pending') {
      return 'activity-members-involvement-row--pending';
    }
    if (entry.status === 'disqualified' || entry.status === 'deleted') {
      return 'activity-members-involvement-row--muted';
    }
    if (entry.ownerType === 'group') {
      return 'activity-members-involvement-row--group';
    }
    if (entry.ownerType === 'asset') {
      return 'activity-members-involvement-row--asset';
    }
    return 'activity-members-involvement-row--accepted';
  }

  protected canViewMemberProfile(entry: ActivityContracts.ActivityMemberDTO): boolean {
    return Boolean(`${entry.userId ?? ''}`.trim());
  }

  protected readonly memberImageCard = (entry: ActivityContracts.ActivityMemberDTO): ImageCardData => {
    this.i18n.revision();
    const card = ActivityMemberImageCardConverter.convert(entry, {
      translate: key => this.i18n.translate(key),
      ownerType: this.ownerRef?.ownerType ?? 'event',
      menuOpen: this.isActionMenuOpen(entry),
      voterLabel: this.i18n.translate('groups.voting.member'),
      checkedInLabel: this.i18n.translate('asset.ticket.checked.in', 'Checked in'),
      paymentPendingLabel: this.i18n.translate('event.member.payment.pending', 'Waiting for payment'),
      formatCheckedInAt: value => this.formatAttendanceDate(value)
    });
    if (this.canViewMemberProfile(entry)) {
      card.mediaActions = [{
        id: 'view-profile',
        guideFieldId: 'member-profile',
        icon: 'visibility',
        ariaLabel: 'view.profile',
        position: 'bottom-right',
        tone: 'info'
      }];
    }
    const items = this.memberActionMenuItems(entry);
    if (items.length) {
      card.menu = {
        id: this.memberActionMenuId(entry),
        title: entry.name,
        items,
        trigger: {
          palette: this.memberActionMenuPalette(entry),
          ariaLabel: `Open actions for ${entry.name}`
        }
      };
    }
    return card;
  };

  protected onMemberImageCardMediaAction(
    entry: ActivityContracts.ActivityMemberDTO,
    event: ImageCardMediaActionEvent
  ): void {
    if (event.action.id === 'view-profile') {
      this.viewMemberProfile(entry, event.sourceEvent);
    }
  }

  protected viewMemberProfile(entry: ActivityContracts.ActivityMemberDTO, event: Event): void {
    event.stopPropagation();
    const userId = `${entry.userId ?? ''}`.trim();
    if (!userId) {
      return;
    }
    this.membersSmartList?.closeMenu();
    this.profileStore.openProfileView({
      userId,
      label: entry.name
    });
    this.cdr.markForCheck();
  }

  private async confirmLeaveEvent(
    owner: ActivityMemberOwnerRef,
    activeUserId: string,
    entry: ActivityContracts.ActivityMemberDTO,
    successor: ActivityContracts.ActivityMemberDTO | null
  ): Promise<void> {
    const previousMembers = this.currentOwnerMembers();
    const previousOwnerUserId = this.eventOwnerUserId();
    const leaveResult = await this.eventsService.leaveEvent(activeUserId, owner.ownerId, {
      removeMembershipOnly: true,
      checkoutState: 'cancelled',
      checkoutResultState: 'deleted'
    });
    if (!leaveResult
        || (leaveResult.changed === false && leaveResult.reason !== 'already-applied')
        || leaveResult.membershipStatus === 'unchanged') {
      throw new Error('Unable to leave event.');
    }

    if (!this.isCurrentMembership(owner, activeUserId)) return;
    const nextMembers = previousMembers.filter(member => member.userId !== entry.userId);
    const record = this.ownerRecord();
    if (record && entry.userId === previousOwnerUserId && successor) {
      this.ownerRecord.set({
        ...record,
        creatorUserId: successor.userId,
        creatorName: successor.name,
        creatorInitials: successor.initials,
        creatorCity: successor.city,
        adminIds: nextMembers
          .filter(member => member.status === 'accepted' && member.role === 'Admin')
          .map(member => member.userId)
      });
    }
    this.applyCommittedMembers(nextMembers, previousMembers);
    this.emitEventLeaveMembersSync(leaveResult);
    if (leaveResult.changed !== false) {
      this.patchEventLeaveCounterDelta(leaveResult.counterDelta ?? null);
    }
  }

  private emitEventLeaveMembersSync(
    result: ActivityContracts.EventParticipationActionResultDTO
  ): void {
    const sourceId = `${result.sourceId ?? this.ownerId}`.trim();
    if (!sourceId) {
      return;
    }
    const acceptedMembers = Math.max(0, Math.trunc(Number(result.acceptedMembers) || 0));
    const pendingMembers = Math.max(0, Math.trunc(Number(result.pendingMembers) || 0));
    this.suppressedOwnerSyncId = sourceId;
    this.activityStore.emitActivityMembersSync({
      id: sourceId,
      acceptedMembers,
      pendingMembers,
      capacityTotal: Math.max(acceptedMembers, Math.trunc(Number(result.capacityTotal) || 0)),
      viewerMembershipRemoved: true
    });
  }

  private patchEventLeaveCounterDelta(delta: UserMenuCounterDeltasDto | null): void {
    const activeUserId = this.activeUserId();
    if (!activeUserId || !delta) {
      return;
    }
    this.activityStore.patchUserCounterDeltas(
      activeUserId,
      delta,
      (this.userProfileStore.activeUserProfile()?.activities ?? null) as Partial<ActivityCounters> | null
    );
  }

  private async confirmMemberAction(
    owner: ActivityMemberOwnerRef,
    actor: string,
    entry: ActivityContracts.ActivityMemberDTO,
    action: PersistedMemberAction
  ): Promise<void> {
    this.suppressedOwnerSyncId = this.memberAssetRequestId ? null : owner.ownerId;
    try {
      const members = await this.activityMembersService.applyMemberAction(owner, entry.userId, action, null, {
        eventId: this.memberEventId, subEventId: this.memberSubEventId, assetRequestId: this.memberAssetRequestId,
        targetMemberId: entry.id.trim() || undefined
      });
      if (this.isCurrentMembership(owner, actor)) this.applyCommittedMembers(members, this.currentOwnerMembers());
    } catch (error) {
      if (this.ownerRef === owner) this.suppressedOwnerSyncId = null;
      throw error;
    }
  }

  private async changeAssetManager(
    owner: ActivityMemberOwnerRef, actor: string, entry: ActivityContracts.ActivityMemberDTO, promote: boolean
  ): Promise<void> {
    const saved = promote
      ? await this.assetsService.makeAssetManager(actor, owner.ownerId, entry.userId)
      : await this.assetsService.revokeAssetManager(actor, owner.ownerId, entry.userId);
    if (!saved) throw new Error(promote ? 'Unable to promote member.' : 'Unable to revoke Asset Manager.');
    if (!this.isCurrentMembership(owner, actor)) return;
    const members = await this.activityMembersService.queryMembersByOwner(owner, {
      eventId: this.memberEventId, subEventId: this.memberSubEventId, assetRequestId: this.memberAssetRequestId
    });
    if (!this.isCurrentMembership(owner, actor)) return;
    const previous = this.currentOwnerMembers();
    const role: ActivityContracts.ActivityMemberDTO['role'] = promote ? 'Manager' : 'Member';
    const next = members.some(member => member.userId === entry.userId && member.role === role)
      ? members
      : previous.map(member => member.userId === entry.userId ? {
          ...member, role, status: 'accepted' as const, ...(promote ? { pendingSource: null, requestKind: null } : {}),
          managerGrantedByUserId: promote ? actor : null, actionAtIso: UiDateUtils.toIsoDateTime(new Date())
        } : member);
    this.applyCommittedMembers(next, previous);
  }

  private async confirmLeaveScopedAsset(owner: ActivityMemberOwnerRef, actorUserId: string): Promise<void> {
    const change = await this.assetsService.applyMemberStatusChange({
      assetId: owner.ownerId, eventId: this.memberEventId, subEventId: this.memberSubEventId, actorUserId, action: 'leave'
    });
    if (change?.status !== 'deleted') throw new Error('Unable to leave this Asset.');
    if (!this.isCurrentMembership(owner, actorUserId)) return;
    const previous = this.currentOwnerMembers();
    const next = change.resourceAssignmentRemoved ? [] : previous.filter(member => member.userId !== actorUserId);
    this.applyCommittedMembers(next, previous, change);
  }

  private async changeAssetOwnership(owner: ActivityMemberOwnerRef, actor: string, takeOver: boolean): Promise<void> {
    if (takeOver) {
      if (!this.canTakeOverAssetResponsibility()) return;
      const asset = await this.assetsService.takeOverOwnedAsset(actor, owner.ownerId);
      if (asset?.ownerUserId?.trim() !== actor || asset.ownerReleasedAtIso?.trim()) {
        throw new Error('Unable to take over this Asset.');
      }
    } else {
      const asset = await this.assetsService.leaveOwnedAsset(actor, owner.ownerId);
      if (asset?.status !== 'UR') throw new Error('Unable to leave this Asset.');
    }
    if (!this.isCurrentMembership(owner, actor)) return;
    this.memberAssetOwnerUserId.set(takeOver ? actor : '');
    if (takeOver) this.canTakeOverAssetResponsibility.set(false);
    else this.canManageMembers.set(false);
    const members = await this.activityMembersService.queryMembersByOwner(owner, {
      eventId: this.memberEventId, subEventId: this.memberSubEventId, assetRequestId: this.memberAssetRequestId
    });
    if (this.isCurrentMembership(owner, actor)) this.applyCommittedMembers(members, this.currentOwnerMembers());
  }

  private memberRemovalDialog(entry: ActivityContracts.ActivityMemberDTO) {
    if (this.isSelfManagedAssetJoinRequestCancellation(entry)) {
      return {
        title: this.i18n.translate('confirmation.cancel.join.request'),
        message: this.i18n.translate('asset.join.cancel.message'),
        confirmLabel: this.i18n.translate('request.cancel'), busyConfirmLabel: 'Cancelling...',
        failureMessage: this.i18n.translate('request.join.cancel.error')
      };
    }
    const scope = this.ownerScopeLabel();
    if (this.isSelfManagedLeave(entry)) {
      return {
        title: `Leave ${scope}?`, message: `You will leave this ${scope}.`,
        confirmLabel: this.i18n.translate('leave.resource'), busyConfirmLabel: 'Leaving...',
        failureMessage: `Unable to leave this ${scope}.`
      };
    }
    const invitation = this.isInvitation(entry) && this.isCurrentUser(entry);
    if (invitation || this.isJoinRequest(entry)) {
      return {
        title: this.i18n.translate(invitation ? 'confirmation.reject.invitation' : 'confirmation.reject.request'),
        message: invitation ? `Reject your invitation to this ${scope}?` : `Reject ${entry.name}'s request to join this ${scope}?`,
        confirmLabel: this.i18n.translate('reject'), busyConfirmLabel: this.i18n.translate('request.reject.busy'),
        failureMessage: this.i18n.translate(invitation ? 'invitation.reject.error' : 'request.reject.error')
      };
    }
    const accepted = entry.status === 'accepted';
    if (accepted && entry.role === 'Admin') {
      return {
        title: this.i18n.translate('confirmation.remove.admin'),
        message: `Remove ${entry.name} as an admin and from this ${scope}?`,
        confirmLabel: this.i18n.translate('member.admin.remove'), busyConfirmLabel: 'Removing admin...',
        failureMessage: this.i18n.translate('member.admin.remove.error')
      };
    }
    const removeMember = accepted || entry.requestKind === 'payment';
    return {
      title: this.i18n.translate(removeMember ? 'confirmation.remove.member' : 'confirmation.delete.invitation'),
      message: removeMember ? `Remove ${entry.name} from this ${scope}?` : `Delete ${entry.name}'s invitation to this ${scope}?`,
      confirmLabel: this.i18n.translate(accepted ? 'remove' : 'delete'),
      busyConfirmLabel: this.i18n.translate(accepted ? 'removing' : 'delete.busy'),
      failureMessage: this.i18n.translate(removeMember ? 'member.remove.error' : 'invitation.delete.error')
    };
  }

  protected deleteLabel(entry: ActivityContracts.ActivityMemberDTO): string {
    if (this.isSelfManagedAssetJoinRequestCancellation(entry)) {
      return 'Cancel join request';
    }
    if (this.isSelfManagedLeave(entry)) {
      return `Leave ${this.ownerScopeLabel()}`;
    }
    if (entry.status === 'accepted' && entry.role === 'Admin') {
      return 'Remove admin';
    }
    if (entry.status === 'accepted' || entry.requestKind === 'payment') {
      return 'Remove member';
    }
    if (this.isInvitation(entry) && this.isCurrentUser(entry)) {
      return 'Reject invitation';
    }
    if (this.isJoinRequest(entry)) {
      return 'Reject request';
    }
    return 'Delete invitation';
  }

  private async applyInvites(
    owner: ActivityMemberOwnerRef,
    actor: string,
    selectedCandidates: readonly ActivityContracts.ActivityMemberDTO[]
  ): Promise<ActivityContracts.ActivityMembersInviteResultDTO> {
    if (!this.isCurrentMembership(owner, actor)) return { members: [], invitedUserIds: [], rejections: [] };
    const previousMembers = this.currentOwnerMembers();
    const candidates = new Set(selectedCandidates.map(candidate => candidate.userId));
    if (!candidates.size || previousMembers.some(member => candidates.delete(member.userId) && !candidates.size)) {
      return { members: [...previousMembers], invitedUserIds: [], rejections: [] };
    }
    this.suppressedOwnerSyncId = this.ownerId;
    let result: ActivityContracts.ActivityMembersInviteResultDTO;
    try {
      result = await this.activityInviteCandidatesService.applyInvites(
        owner.ownerId,
        selectedCandidates,
        owner.ownerType,
        {
          eventId: this.memberEventId,
          subEventId: this.memberSubEventId,
          assetRequestId: this.memberAssetRequestId
        }
      );
    } catch (error) {
      if (this.ownerRef === owner) {
        this.suppressedOwnerSyncId = null;
      }
      throw error;
    }
    if (this.isCurrentMembership(owner, actor)) this.applyCommittedMembers(result.members, this.currentOwnerMembers());
    return result;
  }

  private openMembersPopup(
    ownerId: string,
    options?: {
      parentZIndex?: number;
      ownerUserId?: string;
      communityUnderReview?: boolean;
      followedOrganizers?: boolean;
      subtitle?: string;
      canManage?: boolean;
      viewOnly?: boolean;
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
      lookup?: AppUiTypes.PopupHeaderLookup;
      acceptedMembers?: number;
      pendingMembers?: number;
      capacityMin?: number;
      capacityTotal?: number;
      metricIdentity?: string;
      initialMembers?: readonly ActivityContracts.ActivityMemberDTO[];
      snapshotOnly?: boolean;
      onMembersChanged?: ActivityMembersChangedHandler;
      onTakeOverAsset?: () => void;
      onInvite?: () => void;
    }
  ): void {
    const normalizedOwnerId = ownerId.trim();
    if (!normalizedOwnerId) {
      return;
    }
    this.contactInviteHandler = options?.onInvite ?? null;
    this.navigationParentZIndex.set(options?.parentZIndex ?? null);
    this.communityOwnerUserId.set(options?.ownerUserId ?? '');
    this.communityUnderReview.set(options?.communityUnderReview === true);
    this.followedOrganizers.set(options?.followedOrganizers === true);
    const ownerType = options?.ownerType ?? 'event';
    const lookup = options?.lookup ?? null;
    const snapshotOnly = options?.snapshotOnly === true;
    const providedInitialMembers = (snapshotOnly || ownerType !== 'event' || lookup?.type === 'chat') && Array.isArray(options?.initialMembers)
      ? [...options.initialMembers]
      : null;
    const isScopedAssetOwner = ownerType === 'asset'
      && `${options?.eventId ?? ''}`.trim().length > 0
      && `${options?.subEventId ?? ''}`.trim().length > 0;
    const initialMembers = snapshotOnly ? providedInitialMembers ?? [] : lookup?.type === 'chat'
      ? providedInitialMembers
      : this.activityMembersService.usesLocalDataSource() && !isScopedAssetOwner
        ? providedInitialMembers
        : null;
    this.isOpen = true;
    this.suppressedOwnerSyncId = null;
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = !snapshotOnly && ownerType === 'event' && !this.followedOrganizers() && lookup?.type !== 'chat'
      ? this.explanationGuide.registerContext('event.members')
      : this.explanationGuide.registerContext('members');
    this.membersListPollScheduler.stop({ abort: true });
    this.ownerId = normalizedOwnerId;
    this.memberMetricIdentity = `${options?.metricIdentity ?? ''}`.trim();
    this.lastEmittedMemberMetricBucketSignature = '';
    this.lookupRef = lookup ? { ...lookup } : null;
    this.ownerRef = snapshotOnly || this.followedOrganizers() || lookup?.type === 'chat'
      ? null
      : {
          ownerType,
          ownerId: normalizedOwnerId
        };
    this.memberEventId = `${options?.eventId ?? ''}`.trim();
    this.memberSubEventId = `${options?.subEventId ?? ''}`.trim();
    this.memberAssetRequestId = `${options?.assetRequestId ?? ''}`.trim();
    this.memberResourceType = options?.resourceType ?? null;
    this.memberResourceCapacityMin = Math.max(0, Math.trunc(Number(options?.capacityMin) || 0));
    this.memberAssetOwnerUserId.set(`${options?.assetOwnerUserId ?? ''}`.trim());
    this.scopedBorrowAsset = options?.scopedBorrowAsset === true;
    this.canTakeOverAssetResponsibility.set(options?.canTakeOverAsset === true);
    const explicitParentOwnerId = `${options?.parentOwnerId ?? ''}`.trim();
    const fallbackParentOwnerId = ownerType === 'event' ? '' : this.memberEventId;
    const parentOwnerId = explicitParentOwnerId || fallbackParentOwnerId;
    this.parentOwnerRef = parentOwnerId
      ? {
          ownerId: parentOwnerId,
          ownerType: options?.parentOwnerType ?? 'event'
        }
      : null;
    this.ownerRecord.set(null);
    this.title.set('members');
    this.subtitle.set(options?.subtitle?.trim() || this.i18n.translate('event'));
    this.pendingOnly.set(false);
    this.membersSmartList?.closeMenu();
    this.selectedMemberCount = 0;
    this.membersListReady = false;
    this.clearMembersCache();
    this.resetSummaryState();
    this.requestedCanManageMembers = options?.canManage === true;
    this.viewOnlyMode = snapshotOnly || options?.viewOnly === true;
    this.canManageMembers.set(!this.viewOnlyMode
      && lookup?.type !== 'chat'
      && !this.scopedBorrowAsset
      && this.requestedCanManageMembers);
    this.canShowInviteButton.set(this.canManageMembers());
    this.isLocalMembersSource = this.followedOrganizers() || initialMembers !== null;
    if (initialMembers) {
      this.membersCacheByOwnerId.set(this.membersCacheKey(normalizedOwnerId), initialMembers);
      this.membersCacheByOwnerId.set(
        this.membersCacheKey(normalizedOwnerId, true),
        initialMembers.filter(member => member.status === 'pending')
      );
      if (snapshotOnly || lookup?.type === 'chat') {
        this.pendingInitialMembersDelayOwnerIds.delete(normalizedOwnerId);
      } else {
        this.pendingInitialMembersDelayOwnerIds.add(normalizedOwnerId);
        void this.usersService.warmCachedUsers(
          initialMembers
            .map(member => `${member.userId ?? ''}`.trim())
            .filter(userId => userId.length > 0)
        );
      }
      this.syncCanManageMembers(initialMembers);
    } else {
      this.pendingInitialMembersDelayOwnerIds.delete(normalizedOwnerId);
    }
    this.membersChangeHandler = options?.onMembersChanged ?? null;
    this.takeOverAssetHandler = options?.onTakeOverAsset ?? null;
    this.membersSmartListQuery = {};
    const hasProvidedSummary =
      Number.isFinite(Number(options?.acceptedMembers))
      || Number.isFinite(Number(options?.pendingMembers))
      || Number.isFinite(Number(options?.capacityTotal));
    if (hasProvidedSummary) {
      this.applySummary(
        Number(options?.acceptedMembers) || 0,
        ownerType === 'event' && !initialMembers ? 0 : Number(options?.pendingMembers) || 0,
        Number(options?.capacityTotal) || 0
      );
    } else if (providedInitialMembers) {
      this.applySummaryFromMembers(providedInitialMembers);
    }
    this.cdr.markForCheck();

    if (this.openMembersHydrationTimer) {
      clearTimeout(this.openMembersHydrationTimer);
    }
    this.openMembersHydrationTimer = setTimeout(() => {
      this.openMembersHydrationTimer = null;
      this.syncMembersSmartListQuery();
      if (!snapshotOnly && !this.followedOrganizers() && !this.mingleLive() && this.lookupRef?.type !== 'chat' && options?.ownerType !== 'asset' && options?.ownerType !== 'group' && options?.ownerType !== 'community' && options?.ownerType !== 'case') {
        void this.resolveOwnerPresentation(normalizedOwnerId, options);
      }
      this.cdr.markForCheck();
    }, 0);
  }

  private syncMembersSmartListQuery(): void {
    this.membersSmartListQuery = {
      filters: {
        ownerId: this.ownerId,
        pendingOnly: this.pendingOnly()
      }
    };
  }

  private clearMembersCache(): void {
    this.membersCacheByOwnerId.clear();
    this.pendingInitialMembersDelayOwnerIds.clear();
  }

  private membersCacheKey(ownerId: string, pendingOnly = false): string {
    return JSON.stringify([ownerId.trim(), this.memberEventId, this.memberSubEventId, this.memberAssetRequestId, pendingOnly]);
  }

  private async resolveOwnerPresentation(
    ownerId: string,
    options?: {
      subtitle?: string;
      canManage?: boolean;
    }
  ): Promise<void> {
    const activeUserId = this.activeUserId();
    const cachedRecord = this.eventsService.peekKnownRecordById(activeUserId, ownerId);
    if (cachedRecord) {
      this.applyOwnerRecord(cachedRecord, options);
      return;
    }

    const owner = this.ownerRef;
    const record = await this.eventsService.queryKnownRecordById(activeUserId, ownerId);
    if (!record || !owner || !this.isCurrentMembership(owner, activeUserId)) {
      return;
    }
    this.applyOwnerRecord(record, options);
  }

  private applyOwnerRecord(
    record: ActivityEventRecord,
    options?: {
      subtitle?: string;
      canManage?: boolean;
    }
  ): void {
    this.ownerRecord.set(record);
    this.subtitle.set(record.title.trim() || options?.subtitle?.trim() || this.i18n.translate('event'));
    this.syncCanManageMembers();
    const { acceptedCount, pendingCount, capacityTotal } = this.pendingSummaryState;
    if (!acceptedCount && !pendingCount && !capacityTotal) {
      this.applySummary(record.acceptedMembers, 0, record.capacityTotal);
    }
    this.cdr.markForCheck();
  }

  private async loadMembersPage(
    query: ListQuery<MembersSmartListFilters>
  ): Promise<PageResult<ActivityContracts.ActivityMemberDTO>> {
    const ownerId = query.filters?.ownerId?.trim() ?? '';
    const pendingOnly = query.filters?.pendingOnly === true;
    if (!ownerId || this.ownerId !== ownerId || (this.mingleLive() && this.mingleStore.state()?.waitingForTable)) {
      return { items: [], total: 0 };
    }

    const owner = this.ownerRef;
    const actor = this.activeUserId();
    const cacheKey = this.membersCacheKey(ownerId, pendingOnly);
    let members = this.membersCacheByOwnerId.get(cacheKey);
    if (this.followedOrganizers() && !members) {
      members = await this.followingStore.members();
      if (!this.isOpen || !this.followedOrganizers() || this.ownerId !== ownerId || actor !== this.activeUserId()) return { items: [], total: 0 };
      this.membersCacheByOwnerId.set(cacheKey, members);
      this.applySummaryFromMembers(members);
    }
    if (this.lookupRef?.type === 'chat' && this.lookupRef.id === ownerId && !members) {
      return this.chatsService.queryChatMemberEntriesPage(ownerId, query);
    }
    if (!pendingOnly && members && this.pendingInitialMembersDelayOwnerIds.delete(ownerId)) {
      await this.activityMembersService.waitForMembersRouteDelay();
      if (!owner || !this.isCurrentMembership(owner, actor)) return { items: [], total: 0 };
      members = this.membersCacheByOwnerId.get(cacheKey);
    }
    if (!members) {
      if (!owner) return { items: [], total: 0 };
      const loadedMembers = await this.activityMembersService.queryMembersByOwner(owner, {
        pendingOnly,
        eventId: this.memberEventId,
        subEventId: this.memberSubEventId,
        assetRequestId: this.memberAssetRequestId
      });
      if (!this.isCurrentMembership(owner, actor)) return { items: [], total: 0 };
      members = [...loadedMembers];
      void this.usersService.warmCachedUsers(members.map(member => member.userId));
      this.membersCacheByOwnerId.set(cacheKey, members);
      if (!pendingOnly) {
        this.syncCanManageMembers(members);
        const summary = this.applySummaryFromMembers(members);
        this.membersChangeHandler?.(members, undefined, summary.totals, summary.activeMember?.userId);
      }
    }

    const pageSize = Math.max(1, Number(query.pageSize) || 16);
    const startIndex = Math.max(0, Number(query.page) || 0) * pageSize;
    return {
      items: members.slice(startIndex, startIndex + pageSize),
      total: members.length
    };
  }

  private applyCommittedMembers(
    update: readonly ActivityContracts.ActivityMemberDTO[] | MemberPollPatch,
    previousMembers: readonly ActivityContracts.ActivityMemberDTO[],
    statusChange?: AssetMemberStatusChangeDTO
  ): void {
    if (!this.ownerId) {
      return;
    }
    const patch = 'changes' in update ? update : undefined;
    const nextMembers = 'changes' in update
      ? this.patchPolledMembers(previousMembers, update)
      : update.slice();
    this.membersCacheByOwnerId.set(this.membersCacheKey(this.ownerId), nextMembers);
    this.membersCacheByOwnerId.delete(this.membersCacheKey(this.ownerId, true));
    this.syncCanManageMembers(nextMembers);
    const summary = this.applySummaryFromMembers(nextMembers);
    this.emitResourceMemberDelta(previousMembers, summary, statusChange);
    this.membersSmartList?.closeMenu();
    this.syncVisibleMembers(previousMembers, nextMembers, patch);
    this.membersChangeHandler?.(nextMembers, statusChange, summary.totals, summary.activeMember?.userId);
    if (statusChange) {
      this.emitScopedAssetMemberStatusSync(statusChange, summary);
    }
    this.cdr.markForCheck();
  }

  private patchPolledMembers(
    previousMembers: readonly ActivityContracts.ActivityMemberDTO[],
    { changes, poll }: MemberPollPatch
  ): ActivityContracts.ActivityMemberDTO[] {
    const nextMembers = previousMembers.slice();
    const knownItems = poll.knownItems.slice();
    const summary = this.memberSummaries.get(previousMembers);
    let updated = summary && { ...summary, totals: { ...summary.totals } };
    changes.forEach(({ member, index }) => {
      const previous = nextMembers[index];
      nextMembers[index] = member;
      knownItems[index] = this.memberRevision(member);
      if (!updated) return;
      if (updated.viewerId === previous.userId || updated.viewerId === member.userId) {
        // Re-evaluate the viewer's roles when one of their entries changes.
        updated = undefined;
        return;
      }
      if (updated.successorAdmin === previous && member.status === 'accepted' && member.role === 'Admin'
          && previous.actionAtIso === member.actionAtIso) {
        updated.successorAdmin = member;
      } else if (updated.successorAdmin === previous || (member.status === 'accepted' && member.role === 'Admin'
          && (previous.status !== member.status || previous.role !== member.role || previous.actionAtIso !== member.actionAtIso))) {
        // A change in succession order needs the original roster order to break ties.
        updated = undefined;
        return;
      }
      this.countMember(updated, previous, -1);
      this.countMember(updated, member, 1);
    });
    this.memberPollIndexes.set(nextMembers, { positions: poll.positions, knownItems });
    if (updated) this.memberSummaries.set(nextMembers, updated);
    return nextMembers;
  }

  private emitResourceMemberDelta(
    previousMembers: readonly ActivityContracts.ActivityMemberDTO[],
    next: MemberSummary,
    statusChange?: AssetMemberStatusChangeDTO
  ): void {
    if (
      this.ownerRef?.ownerType !== 'asset'
      || !this.memberEventId
      || !this.memberSubEventId
      || !this.memberResourceType
    ) {
      return;
    }
    const previous = this.memberSummary(previousMembers);
    const acceptedMemberDelta = next.participantCount - previous.participantCount;
    const pendingMemberDelta = next.totals.pendingMembers - previous.totals.pendingMembers;
    const resourceAssignmentRemoved = statusChange?.resourceAssignmentRemoved === true;
    if (acceptedMemberDelta === 0 && pendingMemberDelta === 0 && !resourceAssignmentRemoved) {
      return;
    }
    this.activityStore.emitActivityResourceMemberDeltaSync({
      ownerId: this.memberEventId,
      subEventId: this.memberSubEventId,
      assetId: this.ownerRef.ownerId,
      resourceType: this.memberResourceType,
      acceptedMemberDelta,
      pendingMemberDelta,
      capacityMinDelta: resourceAssignmentRemoved ? -this.memberResourceCapacityMin : 0,
      capacityMaxDelta: resourceAssignmentRemoved ? -this.capacityTotal : 0,
      ...(resourceAssignmentRemoved ? { resourceAssignmentRemoved: true } : {})
    });
  }

  private emitScopedAssetMemberStatusSync(
    change: AssetMemberStatusChangeDTO,
    { participantCount: acceptedMembers, totals: { pendingMembers } }: MemberSummary
  ): void {
    if (
      this.ownerRef?.ownerType !== 'asset'
      || this.memberAssetRequestId.length > 0
      || change.assetId !== this.ownerId
      || change.eventId !== this.memberEventId
      || change.subEventId !== this.memberSubEventId
      || change.userId !== this.activeUserId()
    ) {
      return;
    }
    this.suppressedOwnerSyncId = change.assetId;
    this.activityStore.emitActivityMembersSync({
      id: change.assetId,
      eventId: change.eventId,
      subEventId: change.subEventId,
      acceptedMembers,
      pendingMembers,
      capacityTotal: Math.max(acceptedMembers, this.capacityTotal),
      acceptedMemberDelta: change.acceptedMemberDelta,
      pendingMemberDelta: change.pendingMemberDelta,
      ...(change.resourceAssignmentRemoved ? { resourceAssignmentRemoved: true } : {}),
      memberStatusChange: change
    });
  }

  private syncVisibleMembers(
    previousMembers: readonly ActivityContracts.ActivityMemberDTO[],
    nextMembers: readonly ActivityContracts.ActivityMemberDTO[],
    patch?: MemberPollPatch
  ): void {
    if (!this.membersListReady || !this.membersSmartList) {
      return;
    }
    if (this.pendingOnly() && this.ownerId && this.lookupRef?.type !== 'chat') {
      this.membersCacheByOwnerId.delete(this.membersCacheKey(this.ownerId, true));
      this.membersSmartList.reload();
      return;
    }
    const pendingOnly = this.pendingOnly();
    if (patch && !pendingOnly) {
      const list = this.membersSmartList;
      const loaded = list.visibleItemCount();
      if (patch.changes.every(({ member, index }) =>
        index >= loaded || list.patchVisibleItemByKey(member.id, () => member)
      )) return;
    }
    const previousCount = pendingOnly ? this.memberSummary(previousMembers).totals.pendingMembers : previousMembers.length;
    const nextFilteredMembers = pendingOnly ? nextMembers.filter(member => member.status === 'pending') : nextMembers;
    const visibleCount = Math.max(this.selectedMemberCount, this.membersSmartList.visibleItemCount());
    const allMembersWereVisible = visibleCount >= previousCount;
    let nextVisibleCount = Math.min(nextFilteredMembers.length, visibleCount);
    if (nextFilteredMembers.length > previousCount && allMembersWereVisible) {
      nextVisibleCount = nextFilteredMembers.length;
    }
    this.membersSmartList.replaceVisibleItems(nextFilteredMembers.slice(0, nextVisibleCount), {
      total: nextFilteredMembers.length
    });
  }

  private static readonly EMPTY_MEMBERS: readonly ActivityContracts.ActivityMemberDTO[] = [];

  private currentOwnerMembers(): readonly ActivityContracts.ActivityMemberDTO[] {
    return this.membersCacheByOwnerId.get(this.membersCacheKey(this.ownerId)) ?? EventMembersPopupComponent.EMPTY_MEMBERS;
  }

  private shouldPollMembersList(): boolean {
    return this.isOpen
      && !this.mingleLive()
      && this.membersListReady
      && this.runtimeStore.isDataSourceAvailable()
      && this.lookupRef?.type !== 'chat'
      && (this.ownerRef?.ownerType === 'event' || this.ownerRef?.ownerType === 'community')
      && this.ownerRef.ownerId === this.ownerId;
  }

  private readonly memberPollIndexes = new WeakMap<readonly ActivityContracts.ActivityMemberDTO[], MemberPollIndex>();

  private memberRevision(member: ActivityContracts.ActivityMemberDTO) {
    return { id: member.id, revision: `${member.revision ?? member.actionAtIso ?? member.id}` };
  }

  private membersListPollState(): ActivityMembersListPollState {
    const members = this.currentOwnerMembers();
    let poll = this.memberPollIndexes.get(members);
    if (!poll) {
      const positions = new Map<string, number>();
      const knownItems = members.map((member, index) => {
        positions.set(member.id, index);
        return this.memberRevision(member);
      });
      poll = { positions, knownItems };
      this.memberPollIndexes.set(members, poll);
    }
    return {
      owner: this.ownerRef ? { ...this.ownerRef } : null,
      ownerId: this.ownerId,
      eventId: this.memberEventId,
      subEventId: this.memberSubEventId,
      knownItems: poll.knownItems
    };
  }

  private async pollMembersList(
    state: ActivityMembersListPollState,
    signal?: AbortSignal
  ): Promise<void> {
    const owner = state.owner;
    if (!owner || !state.ownerId || signal?.aborted) {
      return;
    }
    const result = await this.activityMembersService.syncMembersByOwner(
      owner,
      state.knownItems,
      {
        eventId: state.eventId,
        subEventId: state.subEventId
      },
      signal
    );
    if (signal?.aborted
        || !this.isOpen
        || this.ownerId !== state.ownerId
        || this.ownerRef?.ownerId !== state.ownerId
        || this.ownerRef.ownerType !== owner.ownerType
        || this.memberEventId !== state.eventId
        || this.memberSubEventId !== state.subEventId) {
      return;
    }
    if (result.upserts.length === 0 && result.removedIds.length === 0) {
      return;
    }
    const previousMembers = this.currentOwnerMembers();
    const poll = this.memberPollIndexes.get(previousMembers);
    if (!poll || poll.knownItems !== state.knownItems) return;
    if (!result.removedIds.length && poll.positions.size === previousMembers.length) {
      const changes: MemberPollPatch['changes'] = [];
      result.upserts.forEach(member => {
        const index = poll.positions.get(member.id);
        if (index !== undefined) changes.push({ member, index });
      });
      if (changes.length === result.upserts.length) {
        this.applyCommittedMembers({ changes, poll }, previousMembers);
        return;
      }
    }

    // Structural updates retain the current order and append newly seen IDs.
    const removedIds = new Set(result.removedIds);
    const replacements = new Map(result.upserts.map(member => [member.id, member] as const));
    const nextMembers: ActivityContracts.ActivityMemberDTO[] = [];
    previousMembers.forEach(member => {
      if (!removedIds.has(member.id)) nextMembers.push(replacements.get(member.id) ?? member);
    });
    result.upserts.forEach(member => {
      if (poll.positions.has(member.id) && !removedIds.has(member.id)) return;
      if (replacements.delete(member.id)) nextMembers.push(member);
    });
    this.applyCommittedMembers(nextMembers, previousMembers);
  }

  private formatAttendanceDate(value: string): string {
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime())) {
      return value;
    }
    return parsed.toLocaleString(this.i18n.currentLanguage());
  }

  protected canApproveMember(entry: ActivityContracts.ActivityMemberDTO): boolean {
    if (this.viewOnlyMode) {
      return false;
    }
    if (entry.status !== 'pending') {
      return false;
    }
    if (this.isCurrentUser(entry)) {
      return this.ownerRef != null
        && this.ownerRef.ownerType !== 'event'
        && this.isInvitation(entry);
    }
    return this.canManageMembers() && this.isJoinRequest(entry);
  }

  protected canDeleteMember(entry: ActivityContracts.ActivityMemberDTO): boolean {
    if (this.ownerRef?.ownerType === 'case') return !this.viewOnlyMode && (this.isCurrentUser(entry)
      ? ['accepted', 'pending'].includes(entry.status) : this.canManageMembers());
    if (this.ownerRef?.ownerType === 'community') {
      return !this.viewOnlyMode && (this.isCurrentUser(entry)
        || this.canManageMembers() && entry.role !== 'Admin' && entry.userId !== this.communityOwnerUserId());
    }
    if (this.viewOnlyMode) {
      return false;
    }
    if (entry.status === 'disqualified') {
      return false;
    }
    if (this.isSelfManagedAssetJoinRequestCancellation(entry)) {
      return true;
    }
    if (this.ownerRef?.ownerType === 'asset' && entry.status === 'accepted') {
      return this.canManageMembers()
        && !this.isCurrentUser(entry)
        && (this.isActiveUserAssetOwner() || !this.isProtectedManagerMember(entry));
    }
    if (this.isSelfManagedLeave(entry)) {
      return true;
    }
    if (this.ownerRef != null
        && this.ownerRef.ownerType !== 'event'
        && entry.status === 'accepted'
        && this.isProtectedManagerMember(entry)) {
      return false;
    }
    if (this.ownerRef?.ownerType === 'event' && entry.userId === this.eventOwnerUserId()) {
      return false;
    }
    if (this.ownerRef?.ownerType === 'event' && entry.status === 'accepted' && entry.role === 'Admin') {
      return this.isActiveUserEventOwner() && !this.isCurrentUser(entry);
    }
    if (entry.status === 'pending' && this.isInvitation(entry)) {
      return entry.invitedByActiveUser === true
        || (this.ownerRef?.ownerType !== 'event'
          && (this.isCurrentUser(entry) || this.canManageMembers()));
    }
    return this.canManageMembers();
  }

  protected canDisqualifyMember(entry: ActivityContracts.ActivityMemberDTO): boolean {
    if (this.lookupRef?.type === 'chat' || this.viewOnlyMode || this.ownerRef?.ownerType !== 'event' || !this.canManageMembers()) {
      return false;
    }
    return entry.status === 'accepted'
      && !this.isCurrentUser(entry)
      && !this.isProtectedManagerMember(entry);
  }

  protected canReinstateMember(entry: ActivityContracts.ActivityMemberDTO): boolean {
    if (this.lookupRef?.type === 'chat' || this.viewOnlyMode || this.ownerRef?.ownerType !== 'event' || !this.canManageMembers()) {
      return false;
    }
    return entry.status === 'disqualified';
  }

  private canManageVoting(entry: ActivityContracts.ActivityMemberDTO): boolean {
    return this.ownerRef?.ownerType === 'community' && !this.viewOnlyMode && this.canManageMembers()
      && !this.communityUnderReview() && entry.status === 'accepted';
  }

  private requestVotingRight(entry: ActivityContracts.ActivityMemberDTO, grant: boolean, event: AppMenuItemSelectEvent): void {
    if (!this.canManageVoting(entry)) return;
    const key = grant ? 'groups.voting.grant' : 'groups.voting.revoke';
    this.openMemberDialog(event, {
      title: `${key}.title`, message: this.i18n.translateParams(`${key}.message`, { name: entry.name }),
      confirmLabel: key, failureMessage: 'groups.voting.failed',
      onConfirm: (owner, actor) => this.confirmMemberAction(owner, actor, entry, grant ? 'grant-vote' : 'revoke-vote')
    });
  }

  protected canPromoteAdmin(entry: ActivityContracts.ActivityMemberDTO): boolean {
    if (this.ownerRef?.ownerType === 'case') return false;
    if (this.viewOnlyMode
        || !this.ownerRef
        || (this.ownerRef.ownerType === 'asset' && this.scopedBorrowAsset)
        || entry.status !== 'accepted'
        || entry.role === 'Admin'
        || this.isCurrentUser(entry)) {
      return false;
    }
    if (this.ownerRef.ownerType === 'asset' && entry.role === 'Manager') {
      return false;
    }
    return this.ownerRef.ownerType === 'event'
      ? this.isActiveUserEventAdmin()
      : this.canManageMembers();
  }

  protected canToggleOrganizerParticipation(entry: ActivityContracts.ActivityMemberDTO): boolean {
    if (!this.ownerRef || this.ownerRef.ownerType === 'case' || this.lookupRef?.type === 'chat'
      || this.viewOnlyMode || !this.isCurrentUser(entry)
      || (entry.status !== 'accepted' && entry.status !== 'pending')
      || (!this.canManageMembers() && !this.scopedBorrowAsset)) return false;
    if (this.ownerRef.ownerType === 'group' || this.ownerRef.ownerType === 'subEvent') {
      const event = this.eventsService.peekKnownRecordById(this.activeUserId(), this.memberEventId);
      const stage = event?.subEvents?.find(item => item.id === this.memberSubEventId);
      return !!stage && !tournamentParticipationLocked(stage);
    }
    return true;
  }

  protected canRevokeAssetManager(entry: ActivityContracts.ActivityMemberDTO): boolean {
    const activeUserId = this.activeUserId();
    if (this.ownerRef?.ownerType === 'community') return !this.viewOnlyMode && this.canManageMembers()
      && entry.status === 'accepted' && entry.role === 'Admin' && !this.isCurrentUser(entry)
      && entry.userId !== this.communityOwnerUserId() && entry.managerGrantedByUserId === activeUserId;
    return !this.viewOnlyMode
      && this.ownerRef?.ownerType === 'asset'
      && !this.scopedBorrowAsset
      && this.canManageMembers()
      && entry.status === 'accepted'
      && entry.role === 'Manager'
      && !this.isCurrentUser(entry)
      && (this.isActiveUserAssetOwner()
        || (!!activeUserId && entry.managerGrantedByUserId === activeUserId));
  }

  protected canLeaveAssetOwner(entry: ActivityContracts.ActivityMemberDTO): boolean {
    return !this.viewOnlyMode
      && this.ownerRef?.ownerType === 'asset'
      && entry.status === 'accepted'
      && this.isCurrentUser(entry)
      && this.isActiveUserAssetOwner();
  }

  protected canLeaveScopedAssetBorrower(entry: ActivityContracts.ActivityMemberDTO): boolean {
    return !this.viewOnlyMode
      && this.scopedBorrowAsset
      && this.ownerRef?.ownerType === 'asset'
      && this.memberEventId.length > 0
      && this.memberSubEventId.length > 0
      && entry.status === 'accepted'
      && entry.userId !== this.memberAssetOwnerUserId()
      && this.isCurrentUser(entry);
  }

  protected canTakeOverAsset(entry: ActivityContracts.ActivityMemberDTO): boolean {
    return !this.viewOnlyMode
      && this.ownerRef?.ownerType === 'asset'
      && this.canTakeOverAssetResponsibility()
      && (!this.scopedBorrowAsset || this.takeOverAssetHandler !== null)
      && entry.status === 'accepted'
      && entry.role !== 'Manager'
      && this.isCurrentUser(entry);
  }

  private isActiveUserAssetOwner(): boolean {
    const activeUserId = this.activeUserId();
    return this.ownerRef?.ownerType === 'asset'
      && !!activeUserId
      && !!this.memberAssetOwnerUserId()
      && activeUserId === this.memberAssetOwnerUserId();
  }

  protected canStepDownAdmin(entry: ActivityContracts.ActivityMemberDTO): boolean {
    if (this.ownerRef?.ownerType === 'case') return false;
    if (this.viewOnlyMode
        || !this.ownerRef
        || entry.status !== 'accepted'
        || !this.isCurrentUser(entry)) {
      return false;
    }
    if (this.ownerRef.ownerType === 'community') return entry.role === 'Admin' && !this.communityUnderReview();
    if (this.ownerRef.ownerType === 'asset') {
      return false;
    }
    if (this.ownerRef.ownerType === 'event') {
      return entry.role === 'Admin' && entry.userId !== this.eventOwnerUserId();
    }
    return this.isProtectedManagerMember(entry)
      && this.memberSummary(this.currentOwnerMembers()).otherManagers > 0;
  }

  protected canLeaveEvent(entry: ActivityContracts.ActivityMemberDTO): boolean {
    if (this.viewOnlyMode
      || this.ownerRef?.ownerType !== 'event'
      || entry.status !== 'accepted'
      || !this.isCurrentUser(entry)) {
      return false;
    }
    const leavingAsAdmin = entry.role === 'Admin'
      || entry.userId === this.eventOwnerUserId();
    return !leavingAsAdmin
      || this.memberSummary(this.currentOwnerMembers()).successorAdmin !== null;
  }

  protected canReportMember(entry: ActivityContracts.ActivityMemberDTO): boolean {
    if (this.lookupRef?.type === 'chat' || this.ownerRef?.ownerType === 'asset') {
      return false;
    }
    const activeUserId = this.activeUserId();
    if (!activeUserId || entry.userId === activeUserId || entry.status !== 'accepted') {
      return false;
    }
    return !!this.memberSummary(this.currentOwnerMembers()).activeMember;
  }

  private syncCanManageMembers(members: readonly ActivityContracts.ActivityMemberDTO[] = this.currentOwnerMembers()): void {
    if (this.viewOnlyMode) {
      this.canManageMembers.set(false);
      this.canShowInviteButton.set(this.contactInviteHandler !== null);
      return;
    }
    const activeUserId = this.activeUserId();
    const { activeMember, viewerEntries } = this.memberSummary(members);
    const activeMemberCanManage = this.ownerRef?.ownerType === 'event'
      ? activeMember?.role === 'Admin'
      : activeMember?.role === 'Admin' || activeMember?.role === 'Manager';
    const ownerRecord = this.ownerRecord();
    const ownerRecordCanManage = !!ownerRecord && (
      ownerRecord.creatorUserId === activeUserId
      || (ownerRecord.adminIds ?? []).includes(activeUserId)
    );
    this.canManageMembers.set(this.ownerRef?.ownerType === 'community' ? activeMemberCanManage && !this.communityUnderReview() : this.ownerRef?.ownerType === 'event'
      ? ownerRecordCanManage || activeMemberCanManage
      : this.scopedBorrowAsset
        ? canManageScopedAssetMembers(activeUserId, viewerEntries)
        : this.requestedCanManageMembers || ownerRecordCanManage || activeMemberCanManage);
    this.canShowInviteButton.set(this.canManageMembers()
      || (this.ownerRef?.ownerType !== 'community' && this.ownerRef?.ownerType !== 'case') && (this.ownerRef?.ownerType !== 'asset' && !!activeMember));
  }

  // Published rosters are replaced on writes. A viewer change also invalidates permissions.
  private readonly memberSummaries = new WeakMap<readonly ActivityContracts.ActivityMemberDTO[], MemberSummary>();

  private countMember(summary: MemberSummary, member: ActivityContracts.ActivityMemberDTO, delta: 1 | -1): void {
    if (member.status === 'pending') summary.totals.pendingMembers += delta;
    if (member.status === 'accepted') {
      summary.totals.acceptedMembers += delta;
      if (member.organizerOnly !== true) summary.participantCount += delta;
      if (member.userId !== summary.viewerId && (member.role === 'Admin' || member.role === 'Manager')) {
        summary.otherManagers += delta;
      }
    }
  }

  private memberSummary(members: readonly ActivityContracts.ActivityMemberDTO[]): MemberSummary {
    const viewerId = this.activeUserId();
    const cached = this.memberSummaries.get(members);
    if (cached?.viewerId === viewerId) return cached;
    const result: MemberSummary = {
      viewerId, viewerEntries: [], isAdmin: false, participantCount: 0, otherManagers: 0, successorAdmin: null,
      totals: { acceptedMembers: 0, pendingMembers: 0 }
    };
    let earliest = Number.POSITIVE_INFINITY;
    members.forEach(member => {
      this.countMember(result, member, 1);
      if (member.userId !== viewerId) {
        if (member.status === 'accepted' && member.role === 'Admin') {
          const time = UiDateUtils.toSortableDate(member.actionAtIso);
          if (!result.successorAdmin || time < earliest) {
            earliest = time;
            result.successorAdmin = member;
          }
        }
        return;
      }
      result.viewerEntries.push(member);
      if (member.status === 'accepted') {
        result.activeMember ??= member;
        if (member.role === 'Admin') result.isAdmin = true;
      }
    });
    this.memberSummaries.set(members, result);
    return result;
  }

  private applySummaryFromMembers(members: readonly ActivityContracts.ActivityMemberDTO[]): MemberSummary {
    const summary = this.memberSummary(members);
    this.applySummary(
      summary.participantCount,
      summary.totals.pendingMembers,
      Math.max(summary.participantCount, this.capacityTotal, this.ownerRecord()?.capacityTotal ?? 0)
    );
    return summary;
  }

  private applySummary(acceptedCount: number, pendingCount: number, capacityTotal: number): void {
    const nextAcceptedCount = Math.max(0, Math.trunc(Number(acceptedCount) || 0));
    const nextPendingCount = Math.max(0, Math.trunc(Number(pendingCount) || 0));
    this.pendingSummaryState = {
      acceptedCount: nextAcceptedCount,
      pendingCount: nextPendingCount,
      capacityTotal: Math.max(nextAcceptedCount, Math.trunc(Number(capacityTotal) || 0))
    };
    this.flushPendingSummary();
  }

  private applyActivityMembersSync(sync: ActivityMembersSyncState): void {
    if (this.isLocalMembersSource) {
      return;
    }
    if (sync.id === this.suppressedOwnerSyncId) {
      this.suppressedOwnerSyncId = null;
      return;
    }
    const owner = this.ownerRef;
    if (owner?.ownerId !== sync.id) return;
    const actor = this.activeUserId();
    void this.activityMembersService.queryMembersByOwner(owner, {
      eventId: this.memberEventId,
      subEventId: this.memberSubEventId,
      assetRequestId: this.memberAssetRequestId
    })
      .then(members => {
        if (!this.isCurrentMembership(owner, actor)) {
          return;
        }
        const previousMembers = this.currentOwnerMembers();
        const normalizedMembers = [...members];
        this.membersCacheByOwnerId.set(this.membersCacheKey(sync.id), normalizedMembers);
        this.membersCacheByOwnerId.delete(this.membersCacheKey(sync.id, true));
        this.syncCanManageMembers(normalizedMembers);
        this.applySummaryFromMembers(normalizedMembers);
        this.syncVisibleMembers(previousMembers, normalizedMembers);
        this.cdr.markForCheck();
      })
      .catch(() => {
        if (!this.isCurrentMembership(owner, actor)) {
          return;
        }
        if (!this.memberAssetRequestId) this.applySummary(sync.acceptedMembers, 0, sync.capacityTotal);
        this.cdr.markForCheck();
      });
  }

  private isJoinRequest(entry: ActivityContracts.ActivityMemberDTO): boolean {
    if (this.isInvitation(entry)) {
      return false;
    }
    return entry.requestKind === 'join'
      || entry.requestKind === 'approval'
      || (entry.requestKind == null && entry.pendingSource === 'member');
  }

  private isInvitation(entry: ActivityContracts.ActivityMemberDTO): boolean {
    return entry.status === 'pending'
      && entry.requestKind !== 'approval'
      && (entry.requestKind === 'invite'
      || entry.requestKind === 'waitlist-invite'
      || (entry.requestKind == null
        && (entry.pendingSource === 'admin'
          || entry.statusText.toLowerCase().includes('admin approval'))));
  }

  private isCurrentUser(entry: ActivityContracts.ActivityMemberDTO): boolean {
    return entry.userId === this.activeUserId();
  }

  private isSelfManagedAssetJoinRequestCancellation(entry: ActivityContracts.ActivityMemberDTO): boolean {
    return this.ownerRef?.ownerType === 'asset'
      && this.isCurrentUser(entry)
      && entry.status === 'pending'
      && this.isJoinRequest(entry);
  }

  private isSelfManagedLeave(entry: ActivityContracts.ActivityMemberDTO): boolean {
    return this.ownerRef != null
      && this.ownerRef.ownerType !== 'event'
      && !(this.ownerRef.ownerType === 'asset' && entry.status === 'accepted')
      && this.isCurrentUser(entry)
      && (
        entry.status === 'accepted'
        || (entry.status === 'pending' && this.isJoinRequest(entry))
      );
  }

  private eventOwnerUserId(): string {
    return `${this.ownerRecord()?.creatorUserId ?? ''}`.trim();
  }

  private isActiveUserEventOwner(): boolean {
    const activeUserId = this.activeUserId();
    return Boolean(activeUserId) && activeUserId === this.eventOwnerUserId();
  }

  private isActiveUserEventAdmin(): boolean {
    const activeUserId = this.activeUserId();
    if (!activeUserId) {
      return false;
    }
    if (this.isActiveUserEventOwner() || (this.ownerRecord()?.adminIds ?? []).includes(activeUserId)) {
      return true;
    }
    return this.memberSummary(this.currentOwnerMembers()).isAdmin;
  }

  private isProtectedManagerMember(entry: ActivityContracts.ActivityMemberDTO): boolean {
    return entry.role === 'Admin'
      || (this.ownerRef?.ownerType !== 'event' && entry.role === 'Manager');
  }

  private managerRoleLabel(entry: ActivityContracts.ActivityMemberDTO): 'admin' | 'manager' {
    return entry.role === 'Manager' ? 'manager' : 'admin';
  }

  private async waitForMemberActionRender(): Promise<void> {
    await new Promise<void>(resolve => {
      const run = () => resolve();
      if (typeof globalThis.requestAnimationFrame === 'function') {
        globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(run));
        return;
      }
      setTimeout(run, 0);
    });
  }

  private activeUserId(): string {
    const profileId = this.userProfileStore.activeUserId().trim();
    return ['community', 'case'].includes(this.ownerRef?.ownerType ?? '') ? this.workspace.accountId(profileId) : profileId;
  }

  private resetSummaryState(): void {
    this.membersListReady = false;
    this.isSummaryVisible.set(false);
    this.summaryLabel = '0 members';
    this.pendingCount.set(0);
    this.acceptedCount.set(0);
    this.capacityTotal = 0;
    this.pendingSummaryState = {
      acceptedCount: 0,
      pendingCount: 0,
      capacityTotal: 0
    };
    this.lastEmittedMemberMetricBucketSignature = '';
  }

  private flushPendingSummary(): void {
    if (!this.membersListReady) {
      return;
    }
    this.acceptedCount.set(this.pendingSummaryState.acceptedCount);
    this.pendingCount.set(this.pendingSummaryState.pendingCount);
    this.capacityTotal = this.pendingSummaryState.capacityTotal;
    this.summaryLabel = this.pendingCount() > 0
      ? `${this.acceptedCount()} members · ${this.pendingCount()} pending`
      : `${this.acceptedCount()} members`;
    this.isSummaryVisible.set(true);
    this.emitMemberMetricBucketPatch();
  }

  private localizedSummaryLabel(): string {
    this.i18n.revision();
    const members = this.i18n.translateParams('members.count', { count: this.acceptedCount() });
    if (this.pendingCount() <= 0) {
      return members;
    }
    const pending = this.i18n.translateParams('pending.count', { count: this.pendingCount() });
    return `${members} · ${pending}`;
  }

  private emitMemberMetricBucketPatch(): void {
    const identity = this.memberMetricIdentity.trim();
    if (!identity) {
      return;
    }
    const signature = `${identity}:${this.acceptedCount()}:${this.pendingCount()}:${this.capacityTotal}`;
    if (signature === this.lastEmittedMemberMetricBucketSignature) {
      return;
    }
    this.lastEmittedMemberMetricBucketSignature = signature;
    this.activityStore.emitActivityChatMetricBucketPatch({
      identity,
      bucketType: 'members',
      bucket: {
        accepted: this.acceptedCount(),
        pending: this.pendingCount(),
        capacityMin: 0,
        capacityMax: this.capacityTotal
      }
    });
  }

  private ownerScopeLabel(): string {
    if (this.lookupRef?.type === 'chat') {
      return 'chat';
    }
    if (this.ownerRef?.ownerType === 'asset') {
      return 'asset';
    }
    if (this.ownerRef?.ownerType === 'subEvent') {
      return 'sub event';
    }
    if (this.ownerRef?.ownerType === 'group' || this.ownerRef?.ownerType === 'community') {
      return 'group';
    }
    return 'event';
  }
}
