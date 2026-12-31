import { inviteCandidateCard } from '@fssrepository/myscoutee-base/app/shared/ui/converters/profile/invite-candidate-card';
import { RowViewPipe } from '../../../shared/ui/converters/row-view.pipe';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import {
  UiDateUtils,
  I18nPipe,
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
  type SmartListLoadPage,
  DialogStore
} from '@fssrepository/myscoutee-components';
import type * as ActivityContracts from '../../../shared/core/contracts/common/activity.interface';

import {
  signal,
  computed,
  ChangeDetectionStrategy,
  Component,
  HostListener,
  effect,
  untracked,
  inject
} from '@angular/core';
import {
  from
} from 'rxjs';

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
    I18nPipe,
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
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly activityInviteStore = inject(ActivityInvitePopupStore);
  private readonly dialogStore = inject(DialogStore);
  private readonly activityInviteCandidatesService = inject(ActivityInviteCandidatesService);
  private readonly activityMembersService = inject(ActivityMembersService);
  private readonly assetPopupStore = inject(AssetPopupStore);
  private readonly assetStore = inject(AssetStore);
  private readonly profileStore = inject(WorkspaceProfileStore);

  protected readonly popup = this.activityInviteStore.activityInvitePopup;
  protected readonly inviteSort = signal<AppConstants.ActivityInviteSort>('recent');
  protected readonly confirmErrorMessage = signal('');
  protected readonly isConfirmPending = signal(false);
  protected readonly inviteSmartListQuery = computed<Partial<ListQuery<ActivityInviteFilters>>>(() => ({
    filters: { ownerId: this.popup()?.ownerId, sort: this.inviteSort(), fallbackTitle: this.popup()?.title ?? 'invite.members' }
  }));

  private readonly selected = signal<ReadonlyMap<string, ActivityContracts.ActivityMemberDTO>>(new Map());
  private readonly persistedSelectedUserIds = signal<ReadonlySet<string>>(new Set());
  private memberIds: { existing: string[]; pending: string[] } | null = null;
  private readonly sortedLocalCandidates = computed(() => {
    const rows = this.popup()?.initialCandidates;
    if (!rows || this.inviteSort() === 'relevant') return rows;
    return [...rows].sort((a, b) => UiDateUtils.toSortableDate(b.actionAtIso) - UiDateUtils.toSortableDate(a.actionAtIso));
  });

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
    (query, context) => from(this.loadInviteCandidatesPage(query, context?.signal));

  protected readonly invitePopupModel = computed<PopupModel<AssetMemberPickerMenuContext>>(() => {
    const title = this.popup()?.headerTitle ?? 'invite.members';
    const subtitle = this.popup()?.title;
    return {
      title,
      subtitle: subtitle && subtitle !== 'invite.members' ? subtitle : null,
      translateSubtitle: false,
      ariaLabel: title,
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
      const context = this.popup();
      if (context) onCleanup(untracked(() => this.guide.registerContext('members.select')));
      this.inviteSort.set('recent');
      this.memberIds = null;
      this.setInitialSelection(context?.initialSelection ?? []);
      this.confirmErrorMessage.set('');
      this.isConfirmPending.set(false);
    });
  }

  private setInitialSelection(members: readonly ActivityContracts.ActivityMemberDTO[]): void {
    const selected = this.selectionById(members);
    this.selected.set(selected);
    this.persistedSelectedUserIds.set(new Set(selected.keys()));
  }

  private selectionById(members: readonly ActivityContracts.ActivityMemberDTO[]) {
    const selected = new Map<string, ActivityContracts.ActivityMemberDTO>();
    members.forEach(member => {
      const id = member.userId.trim();
      if (id) selected.set(id, member);
    });
    return selected;
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscapePressed(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (!this.popup() || keyboardEvent.defaultPrevented) {
      return;
    }
    keyboardEvent.preventDefault();
    keyboardEvent.stopPropagation();
    this.closeInvitePopup();
  }

  protected closeInvitePopup(event?: Event): void {
    event?.stopPropagation();
    if (this.isConfirmPending()) {
      return;
    }
    const shouldCloseOwnerPopup = this.popup()?.closeOwnerPopupOnClose;
    this.activityInviteStore.closeActivityInvitePopup();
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
    const count = this.selected().size;
    if (this.canSelectAll()) items.push({
      id: 'invite-all', label: 'all', icon: 'groups', kind: 'toggle', layout: 'pill',
      palette: 'teal', surface: 'tinted', showToggleIndicator: true, checked: this.allCandidatesSelected(),
      active: this.allCandidatesSelected(), disabled: this.isConfirmPending() || !this.popup()?.initialCandidates?.length,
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
        this.selected.set(this.allCandidatesSelected() ? new Map() : this.selectionById(this.popup()!.initialCandidates!));
      }
      return;
    }
    if (context.menu === 'invite-basket') {
      if (event.action === 'remove') {
        this.toggleInviteCandidate(context.candidate, event.sourceEvent);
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
    this.inviteSort.set(sort);
  }

  protected canConfirmSelection(): boolean {
    return this.hasSelectionChanges() && !this.isConfirmPending();
  }

  protected async confirmSelection(event?: Event): Promise<void> {
    event?.stopPropagation();
    const context = this.popup();
    if (!context || !this.canConfirmSelection()) return;
    const selected = this.selectedInviteChips();
    this.isConfirmPending.set(true);
    this.confirmErrorMessage.set('');
    try {
      const result = await (context.onApply
        ? context.onApply(selected)
        : this.activityInviteCandidatesService.applyInvites(context.ownerId, selected, context.ownerType));
      if (context !== this.popup()) return;
      this.isConfirmPending.set(false);
      this.closeInvitePopup();
      this.openInviteRejectionNotice(result);
    } catch {
      if (context !== this.popup()) return;
      this.isConfirmPending.set(false);
      this.confirmErrorMessage.set('event.members.invite.not.sent.message');
    }
  }

  private toggleInviteCandidate(candidate: ActivityContracts.ActivityMemberDTO, event?: Event): void {
    event?.stopPropagation();
    const id = candidate.userId.trim();
    if (!id || this.isConfirmPending()) return;
    const current = this.selected();
    if (current.has(id)) {
      const next = new Map(current);
      next.delete(id);
      this.selected.set(next);
    } else if (!this.selectionFull()) {
      const next = this.popup()?.selectionLimit === 1 ? new Map<string, ActivityContracts.ActivityMemberDTO>() : new Map(current);
      this.selected.set(next.set(id, candidate));
    }
  }

  private readonly selectionFull = computed(() => {
    const limit = this.popup()?.selectionLimit;
    return limit !== undefined && limit > 1 && this.selected().size >= limit;
  });

  private canSelectAll(): boolean {
    const context = this.popup();
    return context?.allowSelectAll === true && !context.selectionLimit && !!context.initialCandidates;
  }

  private readonly allCandidatesSelected = computed(() => {
    const rows = this.popup()!.initialCandidates!;
    const selected = this.selected();
    return rows.length > 0 && rows.every(candidate => selected.has(candidate.userId.trim()));
  });

  protected readonly selectedInviteChips = computed(() => [...this.selected().values()]);

  protected inviteMetLabel(entry: ActivityContracts.ActivityMemberDTO): string {
    const parsed = new Date(entry.metAtIso);
    const dateLabel = Number.isNaN(parsed.getTime())
      ? ''
      : parsed.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    const placeLabel = this.popup()?.ownerType === 'community' ? '' : entry.metWhere;
    return [placeLabel, dateLabel].filter(Boolean).join(' · ');
  }

  protected readonly inviteCandidateCard = (candidate: ActivityContracts.ActivityMemberDTO): ImageCardData => {
    return inviteCandidateCard(candidate, this.inviteMetLabel(candidate), this.inviteCandidateMediaActions(candidate));
  };

  private inviteCandidateMediaActions(candidate: ActivityContracts.ActivityMemberDTO): readonly ImageCardMediaAction[] {
    const selected = this.selected().has(candidate.userId.trim());
    return [
      {
        id: 'toggle',
        icon: 'add',
        selectedIcon: 'check',
        ariaLabel: selected ? 'asset.invite.member.unselect.aria' : 'asset.invite.member.select.aria',
        position: 'top-right',
        tone: selected ? 'success' : 'default',
        selected,
        disabled: this.isConfirmPending() || (!selected && this.selectionFull()),
        className: this.persistedSelectedUserIds().has(candidate.userId.trim()) ? 'is-persisted' : null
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
        this.toggleInviteCandidate(candidate, event.sourceEvent);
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

  private async loadInviteCandidatesPage(
    query: ListQuery<ActivityInviteFilters>,
    signal?: AbortSignal
  ): Promise<PageResult<ActivityContracts.ActivityMemberDTO>> {
    const context = this.popup();
    const empty = { items: [], total: 0 };
    if (!context || signal?.aborted || context.ownerId !== query.filters?.ownerId) return empty;
    const pageSize = Math.max(1, Number(query.pageSize) || 16);
    const page = Math.max(0, Number(query.page) || 0);
    const local = this.sortedLocalCandidates();
    if (local) {
      const start = page * pageSize;
      return { items: local.slice(start, start + pageSize), total: local.length };
    }

    const viewer = this.userProfileStore.activeUserId().trim();
    const sort = this.inviteSort();
    const stale = () => signal?.aborted || context !== this.popup() || sort !== this.inviteSort()
      || viewer !== this.userProfileStore.activeUserId().trim();
    const owner = { ownerId: context.ownerId, ownerType: context.ownerType };
    if (!this.memberIds) {
      let members: readonly ActivityContracts.ActivityMemberDTO[] = [];
      if (context.purpose !== 'payment' && owner.ownerType !== 'chat') {
        const cached = this.activityMembersService.peekMembersByOwner(owner);
        members = cached.length || this.activityMembersService.peekSummaryByOwner(owner)
          ? cached : await this.activityMembersService.queryMembersByOwner(owner);
        if (stale()) return empty;
      }
      const pending = members.filter(member =>
        member.userId !== viewer && member.status === 'pending' && member.requestKind === 'invite');
      if (!context.initialSelection) this.setInitialSelection(pending);
      this.memberIds = {
        existing: [...new Set([...members.map(member => member.userId), ...this.persistedSelectedUserIds()])],
        pending: pending.map(member => member.userId)
      };
    }
    const result = await this.activityInviteCandidatesService.queryCandidatesByOwner(
      owner.ownerId, sort, query.filters.fallbackTitle, owner.ownerType,
      this.memberIds.existing, this.memberIds.pending, context.parentOwner,
      page, pageSize, context.purpose
    );
    return stale() ? empty : { items: result.items, total: result.total };
  }

  private hasSelectionChanges(): boolean {
    const selected = this.selected();
    const saved = this.persistedSelectedUserIds();
    return selected.size !== saved.size || this.selectedInviteChips().some(entry => !saved.has(entry.userId.trim()));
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
