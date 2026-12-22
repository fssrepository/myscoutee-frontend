import { RowViewPipe } from '../../../shared/ui/converters/row-view.pipe';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import {
  UiDateUtils,
  ImageCardComponent,
  PopupComponent,
  SmartListComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuTrigger,
  type ImageCardData,
  type ImageCardMediaAction,
  type ImageCardMediaActionEvent,
  type ListQuery,
  type PageResult,
  type PopupControl,
  type PopupModel,
  type SmartListConfig,
  type SmartListItemTemplateContext,
  type SmartListLoadPage,
  DialogStore
} from '@fssrepository/myscoutee-components';
import type * as ActivityContracts from '../../../shared/core/contracts/common/activity.interface';

import {
  signal,
  computed,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  HostListener,
  TemplateRef,
  ViewChild,
  effect,
  untracked,
  inject
} from '@angular/core';
import {
  from
} from 'rxjs';

import {
  AppUtils
} from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';

import {
  ActivityInviteCandidatesService,
  ActivityMembersService
} from '../../../shared/core';
import {
  WorkspaceProfileStore
} from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import {
  AssetPopupStore
} from '../../../shared/ui/context/stores/asset/asset-popup.store';
import {
  AssetStore
} from '../../../shared/ui/context/stores/asset/asset.store';

import type * as AppConstants from '../../../shared/core/common/workspace-constants';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';

interface ActivityInviteFilters {
  ownerId?: string;
  sort?: AppConstants.ActivityInviteSort;
  fallbackTitle?: string;
}

type AssetMemberPickerMenuContext =
  | { menu: 'invite-sort'; sort: AppConstants.ActivityInviteSort }
  | { menu: 'invite-basket'; candidate: ActivityContracts.ActivityMemberDTO }
  | { menu: 'select-all' }
  | { menu: 'confirm' };

@Component({
  selector: 'app-asset-member-picker-popup',
  standalone: true,
  imports: [
    RowViewPipe,
    PopupComponent,
    SmartListComponent,
    ImageCardComponent
  ],
  templateUrl: './asset-member-picker-popup.component.html',
  styleUrls: ['./asset-member-picker-popup.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AssetMemberPickerPopupComponent {
  private readonly guide = inject(ExplanationGuideService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly activityInviteStore = inject(ActivityInvitePopupStore);
  private readonly dialogStore = inject(DialogStore);
  private readonly activityInviteCandidatesService = inject(ActivityInviteCandidatesService);
  private readonly activityMembersService = inject(ActivityMembersService);
  private readonly assetPopupStore = inject(AssetPopupStore);
  private readonly assetStore = inject(AssetStore);
  private readonly profileStore = inject(WorkspaceProfileStore);

  protected isOpen = false;
  protected readonly title = signal('invite.members');
  protected readonly headerTitle = signal('invite.members');
  protected ownerId = '';
  protected readonly ownerType = signal<AppConstants.ActivityMemberOwnerType>('event');
  private parentOwner: ActivityContracts.ActivityMemberOwnerRef | null = null;
  protected readonly inviteSort = signal<AppConstants.ActivityInviteSort>('recent');
  protected readonly selectedUserIds = signal<string[]>([]);
  protected inviteSmartListQuery: Partial<ListQuery<ActivityInviteFilters>> = {};
  protected readonly confirmErrorMessage = signal('');
  protected readonly isConfirmPending = signal(false);

  private sortedLocalCandidates: ActivityContracts.ActivityMemberDTO[] = [];
  private readonly persistedSelectedUserIds = signal(new Set<string>());
  private readonly candidatesByUserId = signal<ReadonlyMap<string, ActivityContracts.ActivityMemberDTO>>(new Map());
  private candidateQueryKey = '';
  private existingInviteMemberUserIds: string[] = [];
  private pendingInviteUserIds: string[] = [];
  private readonly candidatePagesByKey = new Map<string, ActivityContracts.ActivityInviteCandidatesPage>();
  private readonly localCandidates = signal<ActivityContracts.ActivityMemberDTO[]>([]);
  private readonly isLocalCandidateSource = signal(false);
  private purpose:'payment'|undefined;
  private inviteSelectionHydrated = false;
  private initialSelectedMembers: ActivityContracts.ActivityMemberDTO[] | null = null;
  private inviteApplyHandler: ((
    selectedCandidates: readonly ActivityContracts.ActivityMemberDTO[]
  ) => ActivityContracts.ActivityMembersInviteResultDTO | void | Promise<ActivityContracts.ActivityMembersInviteResultDTO | void>) | null = null;
  private closeOwnerPopupOnClose = false;

  @ViewChild('inviteSmartList')
  private inviteSmartList?: SmartListComponent<ActivityContracts.ActivityMemberDTO, ActivityInviteFilters>;

  protected inviteItemTemplateRef?: TemplateRef<SmartListItemTemplateContext<ActivityContracts.ActivityMemberDTO, ActivityInviteFilters>>;

  @ViewChild('inviteItemTemplate', { read: TemplateRef })
  protected set inviteItemTemplate(
    value: TemplateRef<SmartListItemTemplateContext<ActivityContracts.ActivityMemberDTO, ActivityInviteFilters>> | undefined
  ) {
    this.inviteItemTemplateRef = value;
    this.cdr.markForCheck();
  }

  protected readonly inviteSmartListConfig: SmartListConfig<ActivityContracts.ActivityMemberDTO, ActivityInviteFilters> = {
    pageSize: 16,
    defaultView: 'list',
    headerProgress: {
      enabled: true,
      state: () => this.runtimeStore.isDataSourceAvailable() ? 'active' : 'inactive'
    },
    showStickyHeader: false,
    showGroupMarker: () => false,
    emptyLabel: 'no.invite.candidates.right.now',
    emptyDescription: 'invite.candidates.empty.description',
    listLayout: 'card-grid',
    desktopColumns: 4,
    mobileColumns: 2,
    containerClass: {
      'experience-card-list': true,
      'assets-card-list': true,
      'activity-members-list-shell': true
    },
    trackBy: (_index, entry) => entry.id
  };

  protected readonly inviteSmartListLoadPage: SmartListLoadPage<ActivityContracts.ActivityMemberDTO, ActivityInviteFilters> =
    query => from(this.loadInviteCandidatesPage(query));

  protected readonly invitePopupModel = computed<PopupModel<AssetMemberPickerMenuContext>>(() => {
    return {
      title: this.headerTitle(),
      subtitle: this.title() !== 'invite.members' ? this.title() : null,
      translateSubtitle: false,
      ariaLabel: this.headerTitle(),
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerControls: this.invitePopupHeaderControls(),
      toolbarControls: this.invitePopupToolbarControls(),
      onClose: event => this.closeInvitePopup(event),
      onMenuSelect: event => this.onInviteMenuSelect(event.itemSelect)
    };
  });

  protected readonly invitePopupZIndex = computed<number>(() => Math.max(12480, (this.activityInviteStore.activityInvitePopup()?.parentZIndex ?? 0) + 100));

  private invitePopupHeaderControls(): PopupControl<AssetMemberPickerMenuContext>[] {
    return [{
      kind: 'menu',
      id: 'invite-actions',
      menuKind: 'inline',
      items: this.inviteConfirmMenuItems(),
      panelAlign: 'end',
      closeOnSelect: false
    }];
  }

  private invitePopupToolbarControls(): PopupControl<AssetMemberPickerMenuContext>[] {
    return [{
      kind: 'menu',
      id: 'invite-sort',
      align: 'end',
      trigger: this.inviteSortMenuTrigger(),
      items: this.inviteSortMenuItems(),
    }];
  }

  constructor() {
    effect(onCleanup => {
      if (this.activityInviteStore.activityInvitePopup()) onCleanup(untracked(() => this.guide.registerContext('members.select')));
    });
    effect(() => {
      const context = this.activityInviteStore.activityInvitePopup();
      untracked(() => {
        if (!context?.ownerId?.trim()) {
          this.resetState();
          return;
        }
        this.isOpen = true;
        this.ownerId = context.ownerId.trim();
        this.ownerType.set(context.ownerType ?? 'event');
        this.purpose=context.purpose;
        this.parentOwner = context.parentOwner?.ownerId?.trim()
          ? {
              ownerId: context.parentOwner.ownerId.trim(),
              ownerType: context.parentOwner.ownerType
            }
          : null;
        this.title.set(context.title?.trim() || 'invite.members');
        this.headerTitle.set(context.headerTitle?.trim() || 'invite.members');
        this.inviteSort.set('recent');
        this.initialSelectedMembers = Array.isArray(context.initialSelection) ? context.initialSelection.map(m=>({...m})) : null;
        this.selectedUserIds.set([...new Set((context.initialSelection ?? []).map(member => member.userId.trim()).filter(Boolean))]);
        this.persistedSelectedUserIds.set(new Set(this.selectedUserIds()));
        this.confirmErrorMessage.set('');
        this.isConfirmPending.set(false);
        this.sortedLocalCandidates = [];
        this.candidatesByUserId.set(new Map());
        this.candidateQueryKey = '';
        this.existingInviteMemberUserIds = [];
        this.pendingInviteUserIds = [];
        this.candidatePagesByKey.clear();
        this.localCandidates.set(Array.isArray(context.initialCandidates)
          ? context.initialCandidates.map(candidate => ({ ...candidate }))
          : []);
        this.isLocalCandidateSource.set(Array.isArray(context.initialCandidates));
        this.inviteSelectionHydrated = Array.isArray(context.initialSelection);
        this.inviteApplyHandler = context.onApply ?? null;
        this.closeOwnerPopupOnClose = context.closeOwnerPopupOnClose === true;
        this.syncInviteSmartListQuery();
        this.cdr.markForCheck();
      });
    });
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscapePressed(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (!this.isOpen || keyboardEvent.defaultPrevented) {
      return;
    }
    keyboardEvent.preventDefault();
    keyboardEvent.stopPropagation();
    this.closeInvitePopup();
  }

  private indexCandidates(members: readonly ActivityContracts.ActivityMemberDTO[]): void {
    if (!members.length) return;
    this.candidatesByUserId.update(current => {
      const next = new Map(current);
      for (const member of members) next.set(member.userId, member);
      return next;
    });
  }

  protected closeInvitePopup(event?: Event): void {
    event?.stopPropagation();
    if (this.isConfirmPending()) {
      return;
    }
    const shouldCloseOwnerPopup = this.closeOwnerPopupOnClose;
    this.activityInviteStore.closeActivityInvitePopup();
    this.resetState();
    if (shouldCloseOwnerPopup) {
      this.assetStore.closeAssetPopup();
      this.assetPopupStore.resetTicketState();
      this.assetPopupStore.primaryVisibleRef.set(false);
    }
  }

  protected inviteSortMenuTrigger(): AppMenuTrigger {
    return {
      label: this.inviteSort() === 'recent' ? 'recent' : 'relevant',
      icon: this.inviteSort() === 'recent' ? 'schedule' : 'auto_awesome',
      palette: this.inviteSort() === 'recent' ? 'blue' : 'violet',
      disabled: () => this.isConfirmPending(),
      layout: 'pill',
      ariaLabel: 'open.invite.sort'
    };
  }

  protected inviteSortMenuItems(): readonly AppMenuItem<string, AssetMemberPickerMenuContext>[] {
    return [
      {
        id: 'invite-sort-recent',
        label: 'recent',
        icon: 'schedule',
        kind: 'radio',
        active: this.inviteSort() === 'recent',
        palette: 'blue',
        surface: 'tinted',
        context: { menu: 'invite-sort', sort: 'recent' }
      },
      {
        id: 'invite-sort-relevant',
        label: 'relevant',
        icon: 'auto_awesome',
        kind: 'radio',
        active: this.inviteSort() === 'relevant',
        palette: 'violet',
        surface: 'tinted',
        context: { menu: 'invite-sort', sort: 'relevant' }
      }
    ];
  }

  protected inviteConfirmMenuItems(): readonly AppMenuItem<string, AssetMemberPickerMenuContext>[] {
    const hasError = !this.isConfirmPending() && !!this.confirmErrorMessage();
    const items: AppMenuItem<string, AssetMemberPickerMenuContext>[] = [];
    const count = this.selectedInviteCount();
    if (this.canSelectAll()) items.push({
      id: 'invite-all', label: 'all', icon: 'groups', kind: 'toggle', layout: 'pill',
      palette: 'teal', surface: 'tinted', showToggleIndicator: true, checked: this.allCandidatesSelected(),
      active: this.allCandidatesSelected(), disabled: this.isConfirmPending() || this.localCandidates().length === 0,
      closeOnSelect: false, context: { menu: 'select-all' }
    });
    if (count > 0) {
      items.push({
        id: 'invite-basket',
        icon: 'groups',
        openIcon: 'groups',
        palette: 'blue',
        kind: 'branch',
        counter: count,
        ariaLabel: 'open.selected.members',
        items: this.selectedInviteBasketMenuItems()
      });
    }
    items.push({
      id: 'invite-confirm',
      icon: 'done',
      layout: 'action',
      palette: hasError || !this.hasSelectionChanges() ? 'danger' : 'success',
      disabled: !this.canConfirmSelection(),
      ariaLabel: 'invite.selected.members',
      progress: this.isConfirmPending() || hasError
        ? {
            state: this.isConfirmPending() ? 'loading' : 'error',
            shape: 'circle'
          }
        : null,
      context: { menu: 'confirm' }
    });
    return items;
  }

  protected selectedInviteBasketMenuItems(): readonly AppMenuItem<string, AssetMemberPickerMenuContext>[] {
    return this.selectedInviteChips().map(candidate => ({
      id: `invite-basket-${candidate.userId}`,
      label: candidate.name,
      description: this.inviteMetLabel(candidate),
      icon: 'person',
      kind: 'action',
      palette: 'blue',
      surface: 'tinted',
      removable: true,
      removeIcon: 'close',
      removeAriaLabel: `Remove ${candidate.name}`,
      closeOnSelect: false,
      context: { menu: 'invite-basket', candidate }
    }));
  }

  protected onInviteMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const context = event.context as AssetMemberPickerMenuContext | undefined;
    if (!context) {
      return;
    }
    if (context.menu === 'select-all') {
      if (!this.isConfirmPending() && this.canSelectAll()) {
        const selected = this.allCandidatesSelected();
        this.indexCandidates(this.localCandidates());
        this.selectedUserIds.set(selected ? [] : [...new Set(this.localCandidates().map(candidate => candidate.userId))]);
        this.cdr.markForCheck();
      }
      return;
    }
    if (context.menu === 'invite-basket') {
      if (event.action === 'remove') {
        this.toggleInviteCandidate(context.candidate.userId, event.sourceEvent);
      }
      return;
    }
    if (context.menu === 'confirm') {
      void this.confirmSelection(event.sourceEvent);
      return;
    }
    this.selectInviteSort(context.sort);
  }

  private selectInviteSort(sort: AppConstants.ActivityInviteSort): void {
    if (this.isConfirmPending()) {
      return;
    }
    if (this.inviteSort() === sort) {
      this.cdr.markForCheck();
      return;
    }
    this.inviteSort.set(sort);
    this.sortedLocalCandidates = [];
    this.candidatesByUserId.set(new Map());
    this.candidateQueryKey = '';
    this.candidatePagesByKey.clear();
    this.syncInviteSmartListQuery();
    this.inviteSmartList?.reload();
    this.cdr.markForCheck();
  }

  protected canConfirmSelection(): boolean {
    return this.hasSelectionChanges() && !this.isConfirmPending();
  }

  protected async confirmSelection(event?: Event): Promise<void> {
    event?.stopPropagation();
    if (!this.canConfirmSelection()) {
      return;
    }
    const selected = this.selectedInviteChips();
    this.isConfirmPending.set(true);
    this.confirmErrorMessage.set('');
    this.cdr.markForCheck();
    try {
      const result = await this.applySelection(selected);
      this.isConfirmPending.set(false);
      this.cdr.markForCheck();
      this.closeInvitePopup();
      this.openInviteRejectionNotice(result);
    } catch {
      this.isConfirmPending.set(false);
      this.confirmErrorMessage.set('Unable to invite selected members.');
      this.cdr.markForCheck();
    }
  }

  protected toggleInviteCandidate(userId: string, event?: Event): void {
    event?.stopPropagation();
    if (this.isConfirmPending()) {
      return;
    }
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return;
    }
    if (this.selectedIds().has(normalizedUserId)) {
      this.selectedUserIds.set(this.selectedUserIds().filter(id => id !== normalizedUserId));
      this.cdr.markForCheck();
      return;
    }
    const limit = this.activityInviteStore.activityInvitePopup()?.selectionLimit;
    this.selectedUserIds.set(limit === 1 ? [normalizedUserId] : [...this.selectedUserIds(), normalizedUserId]);
    this.cdr.markForCheck();
  }

  private readonly selectedIds = computed(() => new Set(this.selectedUserIds()));

  protected isInviteCandidateSelected(userId: string): boolean {
    return this.selectedIds().has(userId.trim());
  }

  private canSelectAll(): boolean {
    const context = this.activityInviteStore.activityInvitePopup();
    return context?.allowSelectAll === true && !context.selectionLimit && this.isLocalCandidateSource();
  }

  private allCandidatesSelected(): boolean {
    const selected = this.selectedIds();
    return this.localCandidates().length > 0 && this.localCandidates().every(candidate => selected.has(candidate.userId));
  }

  protected isInviteCandidatePersisted(userId: string): boolean {
    return this.persistedSelectedUserIds().has(userId);
  }

  protected selectedInviteCount(): number {
    return this.selectedUserIds().length;
  }

  protected readonly selectedInviteChips = computed<ActivityContracts.ActivityMemberDTO[]>(() => {
    return this.selectedUserIds()
      .map(userId => this.candidatesByUserId().get(userId))
      .filter((entry): entry is ActivityContracts.ActivityMemberDTO => Boolean(entry));
  });

  protected inviteMetLabel(entry: ActivityContracts.ActivityMemberDTO): string {
    const parsed = new Date(entry.metAtIso);
    const dateLabel = Number.isNaN(parsed.getTime())
      ? ''
      : parsed.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    const placeLabel = this.ownerType() === 'community' ? '' : entry.metWhere;
    return [placeLabel, dateLabel].filter(Boolean).join(' · ');
  }

  protected readonly inviteCandidateCard = (candidate: ActivityContracts.ActivityMemberDTO): ImageCardData => {
    return {
      id: candidate.id,
      title: candidate.name,
      subtitle: this.inviteMetLabel(candidate),
      imageUrl: candidate.avatarUrl,
      aspectRatio: '3 / 4',
      mediaFit: 'contain',
      placeholderIcon: 'highlight_off',
      placeholderLabel: candidate.initials,
      layout: 'overlay',
      toneClass: 'subevent-member-image-card activity-member-image-card asset-invite-candidate-card',
      mediaActions: this.inviteCandidateMediaActions(candidate)
    };
  };

  private inviteCandidateMediaActions(candidate: ActivityContracts.ActivityMemberDTO): readonly ImageCardMediaAction[] {
    const selected = this.isInviteCandidateSelected(candidate.userId);
    return [
      {
        id: 'toggle',
        icon: 'add',
        selectedIcon: 'check',
        ariaLabel: selected ? 'asset.invite.member.unselect.aria' : 'asset.invite.member.select.aria',
        position: 'top-right',
        tone: selected ? 'success' : 'default',
        selected,
        disabled: this.isConfirmPending(),
        className: this.isInviteCandidatePersisted(candidate.userId) ? 'is-persisted' : null
      },
      {
        id: 'view',
        icon: 'visibility',
        ariaLabel: 'view.profile',
        position: 'bottom-right',
        tone: 'info',
        disabled: this.isConfirmPending()
      }
    ];
  }

  protected onInviteCandidateMediaAction(
    candidate: ActivityContracts.ActivityMemberDTO,
    event: ImageCardMediaActionEvent
  ): void {
    switch (event.action.id) {
      case 'toggle':
        this.toggleInviteCandidate(candidate.userId, event.sourceEvent);
        return;
      case 'view':
        this.viewCandidateProfile(candidate, event.sourceEvent);
        return;
      default:
        return;
    }
  }

  protected viewCandidateProfile(candidate: ActivityContracts.ActivityMemberDTO, event: Event): void {
    event.stopPropagation();
    const userId = `${candidate.userId ?? ''}`.trim();
    if (!userId) {
      return;
    }
    this.profileStore.openProfileView({
      userId,
      label: candidate.name
    });
  }

  private resetState(): void {
    this.isOpen = false;
    this.title.set('invite.members');
    this.headerTitle.set('invite.members');
    this.ownerId = '';
    this.ownerType.set('event');
    this.purpose=undefined;
    this.parentOwner = null;
    this.inviteSort.set('recent');
    this.selectedUserIds.set([]);
    this.initialSelectedMembers = null;
    this.inviteSmartListQuery = {};
    this.confirmErrorMessage.set('');
    this.isConfirmPending.set(false);
    this.sortedLocalCandidates = [];
    this.persistedSelectedUserIds.set(new Set<string>());
    this.candidatesByUserId.set(new Map());
    this.candidateQueryKey = '';
    this.existingInviteMemberUserIds = [];
    this.pendingInviteUserIds = [];
    this.candidatePagesByKey.clear();
    this.localCandidates.set([]);
    this.isLocalCandidateSource.set(false);
    this.inviteSelectionHydrated = false;
    this.inviteApplyHandler = null;
    this.closeOwnerPopupOnClose = false;
    this.cdr.markForCheck();
  }

  private syncInviteSmartListQuery(): void {
    this.inviteSmartListQuery = {
      filters: {
        ownerId: this.ownerId,
        sort: this.inviteSort(),
        fallbackTitle: this.title()
      }
    };
  }

  private sortLocalCandidates(sort: AppConstants.ActivityInviteSort): ActivityContracts.ActivityMemberDTO[] {
    const candidates = this.localCandidates().map(candidate => ({ ...candidate }));
    if (sort === 'relevant') {
      return candidates;
    }
    return candidates.sort((left, right) => {
      return UiDateUtils.toSortableDate(right.actionAtIso) - UiDateUtils.toSortableDate(left.actionAtIso);
    });
  }

  private async loadInviteCandidatesPage(
    query: ListQuery<ActivityInviteFilters>
  ): Promise<PageResult<ActivityContracts.ActivityMemberDTO>> {
    const ownerId = query.filters?.ownerId?.trim() ?? '';
    if (!ownerId) {
      return {
        items: [],
        total: 0
      };
    }
    const inviteSort = query.filters?.sort === 'relevant' ? 'relevant' : 'recent';
    const queryKey = `${ownerId}:${this.ownerType()}:${this.purpose??'invite'}:${inviteSort}:${query.filters?.fallbackTitle ?? ''}:${this.isLocalCandidateSource() ? 'local' : 'shared'}`;
    if (queryKey !== this.candidateQueryKey) {
      this.sortedLocalCandidates = [];
      this.candidatesByUserId.set(new Map((this.initialSelectedMembers ?? []).map(member => [member.userId, member])));
      this.candidatePagesByKey.clear();
      const activeUserId = this.userProfileStore.activeUserId().trim();
      if (this.isLocalCandidateSource()) {
        this.sortedLocalCandidates = this.sortLocalCandidates(inviteSort);
        this.indexCandidates(this.sortedLocalCandidates);
      } else {
        const ownerRef: ActivityContracts.ActivityMemberOwnerRef = {
          ownerType: this.ownerType(),
          ownerId
        };
        const cachedMembers = this.activityMembersService.peekMembersByOwner(ownerRef);
        const hasCachedMemberState = cachedMembers.length > 0 || !!this.activityMembersService.peekSummaryByOwner(ownerRef);
        let currentMembers = this.purpose==='payment'?[]:hasCachedMemberState
          ? cachedMembers
          : await this.activityMembersService.queryMembersByOwner(ownerRef);

        const persistedMembers = currentMembers.filter(member =>
          member.userId !== activeUserId
          && member.status === 'pending'
          && member.requestKind === 'invite'
        );
        if (this.initialSelectedMembers === null) this.persistedSelectedUserIds.set(new Set(persistedMembers.map(member => member.userId)));
        this.pendingInviteUserIds = persistedMembers.map(member => member.userId);
        this.existingInviteMemberUserIds = [
          ...new Set([
            ...currentMembers.map(member => member.userId),
            ...this.persistedSelectedUserIds()
          ])
        ];
        if (!this.inviteSelectionHydrated) {
          this.selectedUserIds.set([...this.persistedSelectedUserIds()]);
          this.inviteSelectionHydrated = true;
        } else {
          this.selectedUserIds.set(this.selectedUserIds().filter(userId => this.persistedSelectedUserIds().has(userId) || userId.length > 0));
        }
        this.indexCandidates(persistedMembers);
      }
      this.candidateQueryKey = queryKey;
      this.cdr.markForCheck();
    }

    const pageSize = Math.max(1, Number(query.pageSize) || 16);
    const page = Math.max(0, Number(query.page) || 0);
    if (this.isLocalCandidateSource()) {
      const startIndex = page * pageSize;
      return {
        items: this.sortedLocalCandidates.slice(startIndex, startIndex + pageSize),
        total: this.sortedLocalCandidates.length
      };
    }

    const pageKey = `${queryKey}:${page}:${pageSize}`;
    let candidatePage = this.candidatePagesByKey.get(pageKey);
    if (!candidatePage) {
      candidatePage = await this.activityInviteCandidatesService.queryCandidatesByOwner(
        ownerId,
        inviteSort,
        query.filters?.fallbackTitle,
        this.ownerType(),
        this.existingInviteMemberUserIds,
        this.pendingInviteUserIds,
        this.parentOwner,
        page,
        pageSize, this.purpose
      );
      this.candidatePagesByKey.set(pageKey, candidatePage);
    }
    this.indexCandidates(candidatePage.items);
    return {
      items: candidatePage.items.map(candidate => ({ ...candidate })),
      total: candidatePage.total
    };
  }

  private hasSelectionChanges(): boolean {
    if (this.selectedUserIds().length !== this.persistedSelectedUserIds().size) {
      return true;
    }
    return this.selectedUserIds().some(userId => !this.persistedSelectedUserIds().has(userId));
  }

  private async applySelection(
    selected: readonly ActivityContracts.ActivityMemberDTO[]
  ): Promise<ActivityContracts.ActivityMembersInviteResultDTO | void> {
    if (this.inviteApplyHandler) {
      return Promise.resolve(this.inviteApplyHandler(selected));
    }
    return this.activityInviteCandidatesService.applyInvites(this.ownerId, selected, this.ownerType());
  }

  private openInviteRejectionNotice(
    result: ActivityContracts.ActivityMembersInviteResultDTO | void
  ): void {
    const rejections = result?.rejections ?? [];
    if (rejections.length === 0) {
      return;
    }
    const capacityRejected = rejections.some(rejection => rejection.reason === 'capacity-full');
    this.dialogStore.openNotice(
      capacityRejected
        ? 'event.members.invite.capacity.full.message'
        : 'event.members.invite.not.sent.message',
      {
        title: capacityRejected
          ? 'event.members.invite.capacity.full.title'
          : 'event.members.invite.not.sent.title',
        confirmTone: capacityRejected ? 'warning' : 'danger'
      }
    );
  }

}
