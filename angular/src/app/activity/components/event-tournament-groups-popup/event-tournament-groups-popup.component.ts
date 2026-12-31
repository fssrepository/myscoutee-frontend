import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { ActivityUtils } from '../../../shared/core/base/activity-utils';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import {
  CommonModule
} from '@angular/common';
import {
  computed,
  signal,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  HostListener,
  OnDestroy,
  ViewChild,
  effect,
  inject
} from '@angular/core';
import {
  FormsModule
} from '@angular/forms';
import {
  MatIconModule
} from '@angular/material/icon';
import { type KeyedSmartList, patchVisibleRowById } from '../../../shared/ui/smart-list-row';
import { of } from 'rxjs';

import {
  AccordionComponent,
  FormFlowComponent,
  IndicatorComponent,
  PopupComponent,
  SmartListComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type AppMenuTrigger,
  type PopupControl,
  type PopupMenuSelectEvent,
  type PopupModel,
  type PageResult,
  type SmartListConfig,
  type SmartListLoadPage,
  type FormFlowControlModel,
  type FormFlowModel,
  type UiAccordionToggleEvent,
  DialogStore
} from '@fssrepository/myscoutee-components';
import { ActivityResourceBuilder, ActivityResourcesService, EventsService } from '../../../shared/core';
import type * as AppDTOs from '../../../shared/core/contracts';
import type * as ContractTypes from '../../../shared/core/contracts';
import * as AppConstants from '../../../shared/core/common/workspace-constants';
import type { AssetType, SubEventResourceFilter } from '../../../shared/core/common/workspace-constants';

import type { EventTournamentGroupsPopupRequest } from '../../../shared/ui/context/stores/event/event-subevents-popup.store';
import {
  EventTournamentGroupsPopupConverter,
  WorkspaceChatRowConverter,
  type EventTournamentGroupsActionContext,
  type EventTournamentGroupsPopupModel,
  type EventTournamentGroupsStageMenuContext
} from '../../../shared/ui/converters';

import {
  EventSubeventGroupFormPopupComponent, type GroupFormModel
} from '../event-subevent-group-form-popup/event-subevent-group-form-popup.component';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import {
  ActivityStore,
  type ActivityResourceMemberDeltaSyncState
} from '../../../shared/ui/context/stores/activity/activity.store';
import { EventSubeventsPopupStore } from '../../../shared/ui/context/stores/event/event-subevents-popup.store';
import { SubEventResourcePopupStore } from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';

type TournamentGroupsHeaderAction = 'add-group';
type TournamentGroupsTab = 'standings' | 'history';
type TournamentLeaderboardMode = 'Score' | 'Fifa';
type TournamentGroupsAccordionItem = {
  id: string;
  accordion: EventTournamentGroupsPopupModel['accordion'];
};
type TournamentGroupsListFilters = { source: 'tournament-groups' };
const TOURNAMENT_RESOURCE_TYPES: readonly AssetType[] = AppConstants.ASSET_TYPES;
const TOURNAMENT_MEMBER_PALETTES: readonly AppMenuPalette[] = [
  'blue',
  'green',
  'amber',
  'violet',
  'cyan',
  'orange',
  'pink',
  'teal'
];

interface TournamentGroupsHeaderActionContext {
  action: TournamentGroupsHeaderAction;
}

interface TournamentEntryFormModel {
  groupId: string;
  memberId: string;
  scoreValue: number | null;
  homeMemberId: string;
  awayMemberId: string;
  homeScore: number | null;
  awayScore: number | null;
  note: string;
}

interface MingleSeat {
  id: string;
  seatNumber: number;
  name: string;
  initials: string;
  avatarUrl: string | null;
  palette: AppMenuPalette;
  isEmpty: boolean;
}

interface ScoreRow {
  memberId: string;
  memberName: string;
  total: number;
  updates: number;
  positionLabel: string;
  participantState: 'A' | 'DQ' | 'R' | 'V';
  isPlaceholder?: boolean;
}

interface FifaRow {
  memberId: string;
  memberName: string;
  points: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  positionLabel: string;
  participantState: 'A' | 'DQ' | 'R' | 'V';
  isPlaceholder?: boolean;
}

@Component({
  selector: 'app-event-tournament-groups-popup',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    AccordionComponent,
    FormFlowComponent,
    IndicatorComponent,
    PopupComponent,
    SmartListComponent,
    EventSubeventGroupFormPopupComponent, I18nPipe
  ],
  templateUrl: './event-tournament-groups-popup.component.html',
  styleUrl: './event-tournament-groups-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EventTournamentGroupsPopupComponent implements OnDestroy {
  private readonly i18n = inject(I18nService);

  private readonly eventSubeventsStore = inject(EventSubeventsPopupStore);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly eventsService = inject(EventsService);
  private readonly activityResourcesService = inject(ActivityResourcesService);
  private readonly resourcePopupStore = inject(SubEventResourcePopupStore);
  private readonly activitiesStore = inject(ActivitiesPopupStore);
  private readonly memberMenuStore = inject(MemberMenuStore);
  private readonly dialogStore = inject(DialogStore);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private unregisterExplanationContext: (() => void) | null = null;

  protected readonly state = signal<ContractTypes.EventTournamentGroupsStateDTO | null>(null);
  protected readonly selectedStageId = signal<string | null>(null);
  protected selectedGroupId: string | null = null;
  protected readonly openGroupIds = signal<string[]>([]);
  protected isLoading = false;
  protected readonly isMutating = signal(false);
  protected loadError = '';
  protected readonly leaderboardState = signal<ContractTypes.SubEventLeaderboardState | null>(null);
  protected leaderboardLoading = false;
  protected readonly groupTabs = signal<Record<string, TournamentGroupsTab>>({});
  protected readonly detailMemberByGroupId = signal<Record<string, string | null>>({});
  protected showGroupForm = false;
  protected readonly groupFormStageId = signal<string | null>(null);
  protected readonly groupFormGroupId = signal<string | null>(null);
  protected readonly groupForm = signal<GroupFormModel>(this.emptyGroupForm());
  protected showEntryForm = false;
  protected readonly entryForm = signal<TournamentEntryFormModel>(this.emptyEntryForm());

  private handledRequest: EventTournamentGroupsPopupRequest | null = null;
  private handledMembersSyncMs = 0;
  private handledResourceSyncMs = 0;
  private handledResourceMemberDeltaSyncMs = 0;
  private handledResourceMetricsRevision = 0;
  private readonly emittedStagePendingByKey = new Map<string, number>();
  private loadSequence = 0;
  private leaderboardSequence = 0;

  @ViewChild(SmartListComponent)
  private groupsList?: KeyedSmartList<TournamentGroupsAccordionItem, TournamentGroupsListFilters>;

  protected readonly groupsSmartListConfig: SmartListConfig<
    TournamentGroupsAccordionItem,
    TournamentGroupsListFilters
  > = {
    pageSize: 10,
    defaultView: 'list',
    showStickyHeader: false,
    showGroupMarker: () => false,
    emptyLabel: () => this.viewModel().accordion.emptyTitle ?? 'Nothing here yet',
    emptyDescription: () => this.viewModel().accordion.emptyDescription ?? '',
    headerProgress: {
      enabled: true,
      placement: 'inline',
      tone: 'accent'
    },
    trackBy: (_index, item) => item.id
  };

  protected readonly loadGroupsPage: SmartListLoadPage<
    TournamentGroupsAccordionItem,
    TournamentGroupsListFilters
  > = query => {
    const stage = this.viewModel().selectedStage;
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 10));
    const start = page * pageSize;
    return of({
      items: stage ? stage.groups.slice(start, start + pageSize)
        .map((group, index) => this.groupRow(stage, group, start + index)) : [],
      total: stage?.groups.length ?? 0
    } satisfies PageResult<TournamentGroupsAccordionItem>);
  };

  constructor() {
    effect(() => {
      if (this.eventSubeventsStore.eventTournamentGroupsPopup()) {
        this.unregisterExplanationContext ??= this.explanationGuide.registerContext('event.tournament.groups');
      } else {
        this.clearExplanationContext();
      }
    });
    effect(() => {
      const request = this.eventSubeventsStore.eventTournamentGroupsPopup();
      if (request === this.handledRequest) return;
      this.resetState();
      this.handledRequest = request;
      if (!request) return;
      this.selectedStageId.set(request.selectedStageId ?? null);
      this.selectedGroupId = request.selectedGroupId ?? null;
      this.openGroupIds.set(request.selectedGroupId ? [request.selectedGroupId] : []);
      this.state.set(this.contextState(request));
      this.selectedStageId.set(this.resolveSelectedStageId(this.selectedStageId()));
      this.leaderboardState.set(null);
      void this.loadSelectedStageData();
    });

    effect(() => {
      const sync = this.activityStore.activityMembersSync();
      if (!sync || sync.updatedMs === this.handledMembersSyncMs) {
        return;
      }
      this.handledMembersSyncMs = sync.updatedMs;
      if (!this.isOpen()) {
        return;
      }
      this.syncGroupMemberSummaryFromSignal(
        sync.id,
        sync.acceptedMembers,
        sync.pendingMembers
      );
    });

    effect(() => {
      const sync = this.activityStore.activityResourceSync();
      if (!sync || sync.updatedMs === this.handledResourceSyncMs) {
        return;
      }
      this.handledResourceSyncMs = sync.updatedMs;
      if (!this.isOpen()) {
        return;
      }
      const match = this.groupResourceScope(sync.ownerId, sync.subEventId);
      if (match) {
        this.syncResourceCountersFromCache(match.stage.subEventId, match.group.id, sync.assetOwnerUserId);
      }
    });

    effect(() => {
      const sync = this.activityStore.activityResourceMemberDeltaSync();
      if (!sync || sync.updatedMs <= this.handledResourceMemberDeltaSyncMs) {
        return;
      }
      this.handledResourceMemberDeltaSyncMs = sync.updatedMs;
      if (!this.isOpen()) {
        return;
      }
      this.applyResourceMemberDeltaSync(sync);
    });

    effect(() => {
      const update = this.resourcePopupStore.subEventResourceMetricsUpdate();
      if (!update || update.revision === this.handledResourceMetricsRevision) {
        return;
      }
      this.handledResourceMetricsRevision = update.revision;
      if (!this.isOpen()) {
        return;
      }
      const match = this.groupResourceScope(update.ownerId, update.subEventId);
      if (!match) {
        return;
      }
      this.state.set(this.updateGroupResourceMetrics(
        this.state(),
        match.stage.subEventId,
        match.group.id,
        {
          [AppConstants.ASSET_TYPE_TRANSPORT]: {
            accepted: Number(update.subEvent.carsAccepted) || 0,
            pending: Number(update.subEvent.carsPending) || 0,
            capacityMin: Number(update.subEvent.carsCapacityMin) || 0,
            capacityMax: Number(update.subEvent.carsCapacityMax) || 0
          },
          [AppConstants.ASSET_TYPE_ACCOMMODATION]: {
            accepted: Number(update.subEvent.accommodationAccepted) || 0,
            pending: Number(update.subEvent.accommodationPending) || 0,
            capacityMin: Number(update.subEvent.accommodationCapacityMin) || 0,
            capacityMax: Number(update.subEvent.accommodationCapacityMax) || 0
          },
          [AppConstants.ASSET_TYPE_SUPPLIES]: {
            accepted: Number(update.subEvent.suppliesAccepted) || 0,
            pending: Number(update.subEvent.suppliesPending) || 0,
            capacityMin: Number(update.subEvent.suppliesCapacityMin) || 0,
            capacityMax: Number(update.subEvent.suppliesCapacityMax) || 0
          }
        }
      ));
      this.emitGroupsUpdate(match.stage.subEventId, match.group.id);
      this.cdr.markForCheck();
    });

  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscape(event: Event): void {
    if (!this.isOpen()) {
      return;
    }
    if (this.showEntryForm) {
      this.closeEntryForm(event);
      return;
    }
    if (this.showGroupForm) {
      this.closeGroupForm(event);
      return;
    }
    this.close();
  }

  protected readonly isOpen = computed<boolean>(() => Boolean(this.eventSubeventsStore.eventTournamentGroupsPopup()));

  protected close(): void {
    this.eventSubeventsStore.closeEventTournamentGroupsPopup();
  }

  protected readonly viewModel = computed<EventTournamentGroupsPopupModel>(() => {
    this.i18n.revision();
    return EventTournamentGroupsPopupConverter.convert({
      state: this.state(),
      mode: this.eventSubeventsStore.eventTournamentGroupsPopup()?.mode,
      selectedStageId: this.selectedStageId(),
      openGroupIds: [],
      includeGroups: false
    });
  });

  ngOnDestroy(): void {
    this.handledRequest = null;
    this.loadSequence++;
    this.leaderboardSequence++;
    this.clearExplanationContext();
  }

  private clearExplanationContext(): void {
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
  }

  protected readonly tournamentGroupsPopupModel = computed<PopupModel<unknown>>(() => {
    this.i18n.revision();
    const vm = this.viewModel();
    const toolbarControls = this.tournamentGroupsToolbarControls();
    return {
      title: vm.title,
      subtitle: vm.subtitle,
      ariaLabel: vm.title,
      closeAriaLabel: this.isMingleMode() ? 'mingle.tables.close.aria' : 'event.tournament.groups.close.aria',
      closeOnBackdrop: true,
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      headerControls: [{
        kind: 'menu',
        id: 'tournament-stage',
        menuKind: 'select',
        trigger: vm.stageTrigger,
        items: vm.stageItems,
        panelAlign: 'end'
      }],
      toolbarControls,
      onClose: () => this.close(),
      onMenuSelect: event => this.onTournamentGroupsPopupMenuSelect(event)
    };
  });

  private tournamentGroupsToolbarControls(): readonly PopupControl<unknown>[] {
    const items = this.headerActionItems();
    if (items.length === 0) {
      return [];
    }
    return [{
      kind: 'menu',
      id: 'tournament-actions',
      align: 'end',
      menuKind: 'inline',
      items,
      closeOnSelect: false
    }];
  }

  private onTournamentGroupsPopupMenuSelect(event: PopupMenuSelectEvent<unknown>): void {
    if (event.control.id === 'tournament-stage') {
      this.onStageSelect(event.itemSelect as AppMenuItemSelectEvent<string, EventTournamentGroupsStageMenuContext>);
      return;
    }
    if (event.control.id === 'tournament-actions') {
      this.onHeaderActionSelect(event.itemSelect as AppMenuItemSelectEvent<string, TournamentGroupsHeaderActionContext>);
    }
  }

  private groupRow(
    stage: ContractTypes.EventTournamentStageDTO,
    group: ContractTypes.EventTournamentGroupDTO,
    index: number
  ): TournamentGroupsAccordionItem {
    const vm = this.viewModel();
    const item = EventTournamentGroupsPopupConverter.groupAccordionItem(
      stage, group, index, this.openGroupIds()[0] === group.id, vm.canManage, vm.mode
    );
    return { id: group.id, accordion: { items: [item] } };
  }

  private patchGroupRow(groupId: string): void {
    const stage = this.viewModel().selectedStage;
    if (!stage || !this.groupsList) return;
    const index = EventTournamentGroupsPopupConverter.groupPosition(stage, groupId);
    if (index < 0) return;
    patchVisibleRowById(this.groupsList, groupId,
      () => this.groupRow(stage, stage.groups[index], index));
  }

  private setOpenGroup(groupId: string | null): void {
    const previous = this.openGroupIds()[0];
    this.openGroupIds.set(groupId ? [groupId] : []);
    if (previous && previous !== groupId) this.patchGroupRow(previous);
    if (groupId) this.patchGroupRow(groupId);
  }

  protected readonly expandedGroup = computed(() => {
    const group = this.groupById(this.viewModel().selectedStage, this.openGroupIds()[0]);
    if (!group) return null;
    const board = this.leaderboardGroup(group.id);
    const members = this.membersForGroup(group);
    const names = new Map(members.map(member => [member.id, member.name]));
    const advancing = new Set((board?.advancingMemberIds ?? []).map(value => value.trim()).filter(Boolean));
    const palettes = new Map(members.map((member, index) => [
      member.id, this.memberPalette(index)
    ]));
    const standing = <T extends ScoreRow | FifaRow>(row: T) => ({
      ...row,
      advances: row.participantState === 'A' && advancing.has(row.memberId),
      palette: palettes.get(row.memberId) ?? this.fallbackMemberPalette(row.memberId)
    });
    const tab = this.groupTabs()[group.id] ?? 'standings';
    const memberId = this.detailMemberByGroupId()[group.id];
    const mingle = this.isMingleMode();
    const history = !mingle && tab === 'history';
    const scores = this.selectedStageMode() === 'Score';
    return {
      itemId: group.id, group, tab, scores,
      seats: mingle ? this.mingleSeats(group, members) : [],
      scoreRows: !mingle && !history && scores ? board?.scoreRows?.map(standing) ?? [] : [],
      fifaRows: !mingle && !history && !scores ? board?.fifaRows?.map(standing) ?? [] : [],
      memberName: memberId ? names.get(memberId) ?? 'Member' : 'All updates',
      scoreHistory: history && scores ? this.scoreHistory(group).map(entry => ({
        ...entry, label: entry.value > 0 ? `+${entry.value}` : String(entry.value)
      })) : [],
      fifaHistory: history && !scores ? this.fifaHistory(group).map(match => ({
        ...match, home: names.get(match.homeMemberId) ?? 'Member', away: names.get(match.awayMemberId) ?? 'Member'
      })) : []
    };
  });

  protected headerActionItems(): readonly AppMenuItem<string, TournamentGroupsHeaderActionContext>[] {
    const canManage = this.viewModel().canManage && Boolean(this.viewModel().selectedStage);
    if (!canManage) {
      return [];
    }
    return [
      {
        id: 'add-group',
        label: 'event.tournament.group.add.action',
        icon: 'group_add',
        palette: 'green',
        surface: 'tinted',
        layout: 'action',
        disabled: this.isMutating(),
        context: { action: 'add-group' }
      }
    ];
  }

  protected onHeaderActionSelect(event: AppMenuItemSelectEvent<string, TournamentGroupsHeaderActionContext>): void {
    if (event.context?.action !== 'add-group') {
      return;
    }
    const stage = this.viewModel().selectedStage;
    if (!stage) {
      return;
    }
    this.openCreateGroupForm(stage, event.sourceEvent);
  }

  protected onStageSelect(event: AppMenuItemSelectEvent<string, EventTournamentGroupsStageMenuContext>): void {
    const stageId = event.context?.stageId ?? event.id;
    if (!stageId || stageId === this.selectedStageId()) {
      return;
    }
    this.selectedStageId.set(stageId);
    this.isMutating.set(false);
    this.closeGroupForm();
    this.closeEntryForm();
    this.selectedGroupId = null;
    this.openGroupIds.set([]);
    this.leaderboardState.set(null);
    void this.loadSelectedStageData();
    this.cdr.markForCheck();
  }

  protected onAccordionToggle(event: UiAccordionToggleEvent<string>): void {
    const groupId = event.id;
    this.selectedGroupId = groupId;
    this.setOpenGroup(event.open ? groupId : null);
    this.cdr.markForCheck();
  }

  protected onGroupActionSelect(event: AppMenuItemSelectEvent): void {
    const context = event.context as EventTournamentGroupsActionContext | undefined;
    if (!context) {
      return;
    }
    const stage = this.stageById(context.stageId);
    const group = this.groupById(stage, context.groupId);
    if (!stage || !group) {
      return;
    }
    switch (context.action) {
      case 'add-entry':
        this.openEntryForm(stage, group, event.sourceEvent);
        return;
      case 'edit-group':
        this.openEditGroupForm(stage, group, event.sourceEvent);
        return;
      case 'delete-group':
        this.confirmDeleteGroup(stage, group);
        return;
      case 'members':
        this.openResourcePopup('Members', stage, group, event.sourceEvent);
        return;
      case 'transport':
        this.openResourcePopup(AppConstants.ASSET_TYPE_TRANSPORT, stage, group, event.sourceEvent);
        return;
      case 'accommodation':
        this.openResourcePopup(AppConstants.ASSET_TYPE_ACCOMMODATION, stage, group, event.sourceEvent);
        return;
      case 'supplies':
        this.openResourcePopup(AppConstants.ASSET_TYPE_SUPPLIES, stage, group, event.sourceEvent);
        return;
    }
  }

  protected readonly selectedStageMode = computed<TournamentLeaderboardMode>(() => {
    const stage = this.viewModel().selectedStage;
    return stage?.leaderboardType === 'Fifa' ? 'Fifa' : 'Score';
  });

  protected readonly isMingleMode = computed<boolean>(() => this.eventSubeventsStore.eventTournamentGroupsPopup()?.mode === 'Mingle');

  private mingleSeats(group: ContractTypes.EventTournamentGroupDTO, members: readonly ContractTypes.SubEventLeaderboardMember[]): MingleSeat[] {
    return members.map((member, index) => {
      const seatNumber = index + 1;
      const name = `${member.name ?? ''}`.trim();
      const isGeneratedPlaceholder = member.id === `${group.id}-member-${seatNumber}`
        && name === `Member ${seatNumber}`;
      const isEmpty = !name || name === '-----' || isGeneratedPlaceholder;
      const suppliedInitials = `${member.initials ?? ''}`.trim();
      const initials = suppliedInitials || name.split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part.charAt(0).toUpperCase())
        .join('') || '?';

      return {
        id: member.id,
        seatNumber,
        name: isEmpty ? '' : name,
        initials: isEmpty ? '' : initials,
        avatarUrl: isEmpty ? null : `${member.avatarUrl ?? ''}`.trim() || null,
        palette: this.memberPalette(index),
        isEmpty
      };
    });
  }

  protected selectTab(groupId: string, tab: TournamentGroupsTab, event?: Event): void {
    event?.stopPropagation();
    this.groupTabs.set({
      ...this.groupTabs(),
      [groupId]: tab
    });
    this.cdr.markForCheck();
  }

  protected openMemberHistory(groupId: string, memberId: string, event?: Event): void {
    event?.stopPropagation();
    if (!memberId) {
      return;
    }
    this.detailMemberByGroupId.set({
      ...this.detailMemberByGroupId(),
      [groupId]: memberId
    });
    this.selectTab(groupId, 'history');
  }

  protected scoreHistory(group: ContractTypes.EventTournamentGroupDTO): ContractTypes.SubEventLeaderboardScoreEntry[] {
    const selectedMemberId = this.detailMemberByGroupId()[group.id] ?? '';
    const entries = this.leaderboardGroup(group.id)?.scoreEntries ?? [];
    return entries
      .filter(entry => !selectedMemberId || entry.memberId === selectedMemberId)
      .map(entry => ({ ...entry }))
      .sort((left, right) => right.createdAtMs - left.createdAtMs);
  }

  protected fifaHistory(group: ContractTypes.EventTournamentGroupDTO): ContractTypes.SubEventLeaderboardFifaMatch[] {
    const selectedMemberId = this.detailMemberByGroupId()[group.id] ?? '';
    const matches = this.leaderboardGroup(group.id)?.fifaMatches ?? [];
    return matches
      .filter(match => !selectedMemberId || match.homeMemberId === selectedMemberId || match.awayMemberId === selectedMemberId)
      .map(match => ({ ...match }))
      .sort((left, right) => right.createdAtMs - left.createdAtMs);
  }

  protected readonly groupFormTitle = computed<string>(() => {
    return this.groupFormGroupId() ? 'Edit Group' : 'Create Group';
  });

  protected readonly groupFormStageTitle = computed<string>(() => {
    return this.stageById(this.groupFormStageId())?.title ?? '';
  });

  protected readonly canSaveGroupForm = computed<boolean>(() => {
    return this.canManageGroups() && !this.groupFieldInvalid() && !this.isMutating();
  });

  protected readonly groupFieldInvalid = computed<boolean>(() => {
    return !this.groupForm().name.trim();
  });

  private currentStageRequest(request: EventTournamentGroupsPopupRequest | null, stageId: string): boolean {
    return !!request && request === this.handledRequest && request === this.eventSubeventsStore.eventTournamentGroupsPopup()
      && this.selectedStageId() === stageId;
  }

  protected async saveGroupForm(event: Event): Promise<void> {
    event.stopPropagation();
    const stageId = this.groupFormStageId() ?? this.viewModel().selectedStage?.subEventId ?? '';
    if (!this.canSaveGroupForm() || !stageId) {
      return;
    }
    const request = this.handledRequest;
    const form = this.groupForm();
    const groupId = this.groupFormGroupId();
    this.isMutating.set(true);
    try {
      const nextState = await this.eventsService.saveTournamentGroup({
        actorUserId: this.activeUserId(),
        eventId: this.requestEventId(),
        slotId: this.requestSlotId(),
        subEventId: stageId,
        groupId,
        name: form.name,
        capacityMin: form.capacityMin,
        capacityMax: form.capacityMax
      });
      if (!this.currentStageRequest(request, stageId)) return;
      if (nextState) {
        let selected = groupId;
        const name = form.name.trim();
        this.state.set(this.mergeGroupsState(this.state(), nextState, (previous, group) => {
          if (!selected && previous.subEventId === stageId && group.name === name
            && EventTournamentGroupsPopupConverter.groupPosition(previous, group.id) < 0) {
            selected = group.id;
          }
        }));
        this.selectedStageId.set(stageId);
        if (selected) {
          this.selectedGroupId = selected;
          this.openGroupIds.set([selected]);
        }
        this.leaderboardState.set(null);
        await this.loadGroupsForStage(stageId);
        if (!this.currentStageRequest(request, stageId)) return;
      }
      this.closeGroupForm();
    } finally {
      if (this.currentStageRequest(request, stageId)) {
        this.isMutating.set(false);
        this.cdr.markForCheck();
      }
    }
  }

  protected closeGroupForm(event?: Event): void {
    event?.stopPropagation();
    this.showGroupForm = false;
    this.groupFormStageId.set(null);
    this.groupFormGroupId.set(null);
    this.groupForm.set(this.emptyGroupForm());
  }

  protected entryGroupLabel(): string {
    return this.groupById(this.viewModel().selectedStage, this.entryForm().groupId)?.name ?? this.i18n.translate('group');
  }

  protected entryFormSubtitle(): string {
    return this.selectedStageMode() === 'Fifa' ? 'Match result' : 'Score update';
  }

  protected readonly tournamentEntryPopupModel = computed<PopupModel<unknown>>(() => {
    this.i18n.revision();
    const title = this.entryGroupLabel();
    return {
      title,
      subtitle: this.entryFormSubtitle(),
      ariaLabel: title,
      closeAriaLabel: 'event.tournament.entry.close.aria',
      closeOnBackdrop: true,
      size: 'default',
      height: 'auto',
      headerTone: 'accent',
      bodyLayout: 'overflow',
      backdropTone: 'dim',
      headerControls: [{
        kind: 'menu',
        id: 'tournament-entry-save',
        menuKind: 'inline',
        items: this.entrySaveMenuItems(),
        closeOnSelect: false
      }],
      onClose: event => this.closeEntryForm(event),
      onMenuSelect: event => this.onTournamentEntryPopupMenuSelect(event)
    };
  });

  protected entryMemberTrigger(menu: 'score' | 'home' | 'away'): AppMenuTrigger {
    return {
      label: this.memberNameForEntry(menu),
      icon: 'person',
      palette: this.entryMemberPalette(menu),
      layout: 'field',
      ariaLabel: 'payment.cash.select.member'
    };
  }

  protected readonly entryFormFlowModel = computed<FormFlowModel>(() => {
    this.i18n.revision();
    const isFifa = this.selectedStageMode() === 'Fifa';
    return {
      title: this.entryGroupLabel(),
      subtitle: this.entryFormSubtitle(),
      layout: 'grouped',
      header: false,
      allowMenuOverflow: true,
      summary: { enabled: false },
      completion: { controls: 'required' },
      save: null,
      steps: [
        {
          id: 'entry',
          title: 'Entry',
          controls: isFifa
            ? [
                this.entryMemberControl('home', 'Member A'),
                this.entryMemberControl('away', 'Member B'),
                {
                  id: 'homeScore',
                  bind: 'homeScore',
                  kind: 'number',
                  layout: 'half',
                  label: 'event.tournament.score.a.label',
                  min: 0,
                  step: 1,
                  placeholder: '0',
                  required: true
                },
                {
                  id: 'awayScore',
                  bind: 'awayScore',
                  kind: 'number',
                  layout: 'half',
                  label: 'event.tournament.score.b.label',
                  min: 0,
                  step: 1,
                  placeholder: '0',
                  required: true
                },
                this.entryNoteControl()
              ]
            : [
                this.entryMemberControl('score', 'Tag'),
                {
                  id: 'scoreValue',
                  bind: 'scoreValue',
                  kind: 'number',
                  layout: 'half',
                  label: 'event.tournament.score.label',
                  step: 1,
                  placeholder: '+3',
                  required: true
                },
                this.entryNoteControl()
              ]
        }
      ]
    };
  });

  protected entrySaveMenuItems(): readonly AppMenuItem<'save-entry'>[] {
    return [{
      id: 'save-entry',
      icon: 'done',
      kind: 'action',
      palette: this.isMutating() || this.canSubmitEntry() ? 'success' : 'danger',
      disabled: !this.canSubmitEntry(),
      ariaLabel: 'event.tournament.entry.save.action',
      progress: this.isMutating()
        ? {
            state: 'loading',
            shape: 'circle'
          }
        : null
    }];
  }

  private onTournamentEntryPopupMenuSelect(event: PopupMenuSelectEvent<unknown>): void {
    if (event.itemSelect.id === 'save-entry') {
      void this.saveEntryForm(event.itemSelect.sourceEvent);
    }
  }

  protected onEntryFormFlowChange(value: unknown): void {
    const record = this.recordValue(value);
    const { firstMemberId, secondMemberId } = this.entryMembers();
    const homeMemberId = this.entryMemberIdValue(record['homeMemberId'], firstMemberId);
    let awayMemberId = this.entryMemberIdValue(record['awayMemberId'], secondMemberId);
    if (homeMemberId && homeMemberId === awayMemberId) {
      awayMemberId = homeMemberId === firstMemberId ? secondMemberId : firstMemberId;
    }
    this.entryForm.set({
      groupId: this.entryForm().groupId,
      memberId: this.entryMemberIdValue(record['memberId'], firstMemberId),
      scoreValue: this.integerOrNull(record['scoreValue']),
      homeMemberId,
      awayMemberId,
      homeScore: this.integerOrNull(record['homeScore'], true),
      awayScore: this.integerOrNull(record['awayScore'], true),
      note: `${record['note'] ?? ''}`
    });
  }

  private entryMemberControl(menu: 'score' | 'home' | 'away', label: string): FormFlowControlModel {
    const bind = menu === 'score' ? 'memberId' : `${menu}MemberId`;
    return {
      id: bind,
      bind,
      kind: 'menu',
      layout: 'half',
      label,
      required: true,
      config: {
        kind: 'select',
        layout: 'row',
        panelMode: 'auto',
        closeOnSelect: true,
        trigger: this.entryMemberTrigger(menu),
        items: this.entryMemberFlowItems(menu)
      }
    };
  }

  private entryNoteControl(): FormFlowControlModel {
    return {
      id: 'note',
      bind: 'note',
      kind: 'text',
      layout: 'wide',
      label: 'note',
      placeholder: 'event.tournament.entry.reason.placeholder'
    };
  }

  private entryMemberFlowItems(menu: 'score' | 'home' | 'away'): readonly AppMenuItem<string, { menu: 'score' | 'home' | 'away'; memberId: string }>[] {
    const selectedId = this.entrySelectedMemberId(menu);
    return this.entryMembers().members.map((member, index) => ({
      id: member.id,
      label: member.name,
      icon: 'person',
      kind: 'radio',
      palette: this.memberPalette(index),
      surface: 'tinted',
      active: member.id === selectedId,
      context: { menu, memberId: member.id }
    }));
  }

  protected canSubmitEntry(): boolean {
    if (!this.canManageGroups() || this.isMutating()) {
      return false;
    }
    if (!this.canAddScoreToStage(this.viewModel().selectedStage)) {
      return false;
    }
    const { byId } = this.entryMembers();
    if (this.selectedStageMode() === 'Fifa') {
      return byId.has(this.entryForm().homeMemberId)
        && byId.has(this.entryForm().awayMemberId)
        && this.entryForm().homeMemberId !== this.entryForm().awayMemberId
        && this.entryForm().homeScore !== null
        && this.entryForm().awayScore !== null;
    }
    return byId.has(this.entryForm().memberId)
      && this.entryForm().scoreValue !== null;
  }

  protected async saveEntryForm(event: Event): Promise<void> {
    event.stopPropagation();
    const stage = this.viewModel().selectedStage;
    if (!stage || !this.canSubmitEntry()) {
      return;
    }
    const request = this.handledRequest;
    this.isMutating.set(true);
    try {
      const nextLeaderboard = await this.eventsService.upsertSubEventLeaderboardEntry({
        actorUserId: this.activeUserId(),
        eventId: this.eventId(),
        subEventId: stage.subEventId,
        groupId: this.entryForm().groupId,
        mode: this.selectedStageMode(),
        memberId: this.entryForm().memberId,
        scoreValue: this.entryForm().scoreValue,
        note: this.entryForm().note,
        homeMemberId: this.entryForm().homeMemberId,
        awayMemberId: this.entryForm().awayMemberId,
        homeScore: this.entryForm().homeScore,
        awayScore: this.entryForm().awayScore
      });
      if (!this.currentStageRequest(request, stage.subEventId)) return;
      if (nextLeaderboard) {
        this.leaderboardState.set(nextLeaderboard);
      }
      this.closeEntryForm();
    } finally {
      if (this.currentStageRequest(request, stage.subEventId)) {
        this.isMutating.set(false);
        this.cdr.markForCheck();
      }
    }
  }

  protected closeEntryForm(event?: Event): void {
    event?.stopPropagation();
    this.showEntryForm = false;
    this.entryForm.set(this.emptyEntryForm());
  }

  private contextState(request: EventTournamentGroupsPopupRequest): ContractTypes.EventTournamentGroupsStateDTO {
    const eventId = (request.slotId ?? request.eventId).trim();
    const stages = request.stages.map((stage, index) => ({
      ...stage,
      subEventId: `${stage.subEventId ?? ''}`.trim() || `stage-${index + 1}`,
      title: `${stage.title ?? ''}`.trim() || `Stage ${index + 1}`,
      description: `${stage.description ?? ''}`.trim(),
      location: `${stage.location ?? ''}`.trim(),
      startAt: `${stage.startAt ?? ''}`.trim(),
      endAt: `${stage.endAt ?? ''}`.trim(),
      stageNumber: Math.max(1, Math.trunc(Number(stage.stageNumber) || index + 1)),
      leaderboardType: stage.leaderboardType === 'Fifa' ? 'Fifa' : 'Score',
      advancePerGroup: Math.max(0, Math.trunc(Number(stage.advancePerGroup) || 0)),
      groups: []
    }));
    return {
      eventId,
      title: request.title?.trim() || 'groups.title',
      subtitle: '',
      canManage: request.canManage === true,
      stages
    };
  }

  private resolveSelectedStageId(stageId: string | null | undefined): string | null {
    const requestedId = `${stageId ?? ''}`.trim();
    if (requestedId && this.state()?.stages.some(stage => stage.subEventId === requestedId)) {
      return requestedId;
    }
    return this.state()?.stages[0]?.subEventId ?? null;
  }

  private stateWithStageGroups(
    state: ContractTypes.EventTournamentGroupsStateDTO | null,
    stageId: string,
    groups: readonly ContractTypes.EventTournamentGroupDTO[]
  ): ContractTypes.EventTournamentGroupsStateDTO | null {
    if (!state) {
      return null;
    }
    return {
      ...state,
      stages: state.stages.map(stage => stage.subEventId === stageId
        ? {
            ...stage,
            groups: groups.map(group => ({ ...group }))
          }
        : stage)
    };
  }

  private mergeGroupsState(
    base: ContractTypes.EventTournamentGroupsStateDTO | null,
    loaded: ContractTypes.EventTournamentGroupsStateDTO | null,
    onGroup?: (previous: ContractTypes.EventTournamentStageDTO, group: ContractTypes.EventTournamentGroupDTO) => void
  ): ContractTypes.EventTournamentGroupsStateDTO | null {
    if (!base) {
      return loaded;
    }
    if (!loaded) {
      return base;
    }
    const loadedStagesById = new Map(loaded.stages.map(stage => [stage.subEventId, stage]));
    return {
      ...base,
      canManage: base.canManage === true || loaded.canManage === true,
      stages: base.stages.map(stage => ({
        ...stage,
        groups: loadedStagesById.get(stage.subEventId)?.groups.map(group => {
          onGroup?.(stage, group);
          return { ...group };
        }) ?? stage.groups
      }))
    };
  }

  private async loadSelectedStageData(): Promise<void> {
    const stageId = this.selectedStageId() ?? this.viewModel().selectedStage?.subEventId ?? null;
    if (!stageId) {
      return;
    }
    this.selectedStageId.set(stageId);
    await this.loadGroupsForStage(stageId);
  }

  private async loadGroupsForStage(stageId: string): Promise<void> {
    const request = this.eventSubeventsStore.eventTournamentGroupsPopup();
    const eventId = `${request?.eventId ?? ''}`.trim();
    const normalizedStageId = stageId.trim();
    if (!eventId || !normalizedStageId) {
      return;
    }
    const sequence = ++this.loadSequence;
    const current = () => sequence === this.loadSequence && this.currentStageRequest(request, normalizedStageId);
    this.leaderboardSequence++;
    this.leaderboardLoading = false;
    this.isLoading = true;
    this.loadError = '';
    this.leaderboardState.set(null);
    this.cdr.markForCheck();
    try {
      const snapshot = await this.eventsService.queryTournamentStageSnapshot({
        userId: this.activeUserId(),
        eventId,
        slotId: request?.slotId ?? null,
        stageId: normalizedStageId
      });
      if (!current()) {
        return;
      }
      this.state.set(this.stateWithStageGroups(this.state(), normalizedStageId, snapshot.groups));
      this.selectedStageId.set(normalizedStageId);
      this.leaderboardState.set(snapshot.leaderboard);
      this.emitGroupsUpdate(normalizedStageId);
      const selectedStage = this.stageById(normalizedStageId);
      if (this.selectedGroupId && this.groupById(selectedStage, this.selectedGroupId)) {
        this.openGroupIds.set([this.selectedGroupId]);
      } else {
        this.selectedGroupId = null;
        this.openGroupIds.set([]);
      }
    } catch {
      if (current()) this.loadError = 'Groups are not available right now.';
    } finally {
      if (current()) {
        this.isLoading = false;
        this.cdr.markForCheck();
      }
    }
  }

  private async loadLeaderboardForStage(stageId: string): Promise<void> {
    const eventId = this.eventId();
    if (!eventId || !stageId) {
      return;
    }
    const request = this.handledRequest;
    const sequence = ++this.leaderboardSequence;
    this.leaderboardLoading = true;
    this.cdr.markForCheck();
    try {
      const state = await this.eventsService.querySubEventLeaderboard(eventId, stageId).catch(() => null);
      if (sequence !== this.leaderboardSequence || !this.currentStageRequest(request, stageId)) {
        return;
      }
      this.leaderboardState.set(state);
    } finally {
      if (sequence === this.leaderboardSequence) {
        this.leaderboardLoading = false;
        this.cdr.markForCheck();
      }
    }
  }

  private syncResourceCountersFromCache(
    stageId: string | null | undefined,
    groupId: string | null | undefined,
    assetOwnerUserId?: string | null
  ): void {
    const normalizedStageId = this.normalizeId(stageId);
    const normalizedGroupId = this.normalizeId(groupId);
    const normalizedAssetOwnerUserId = this.normalizeId(assetOwnerUserId)
      || this.activityResourcesService.activeAssetOwnerUserId();
    if (!normalizedStageId || !normalizedGroupId || !normalizedAssetOwnerUserId) {
      return;
    }
    const ownerId = this.groupMemberOwnerId(normalizedStageId, normalizedGroupId);
    this.applyResourceCounters(
      ownerId,
      normalizedStageId,
      normalizedGroupId,
      normalizedAssetOwnerUserId,
      this.activityResourcesService.peekSubEventResourceState(ownerId, normalizedStageId, normalizedAssetOwnerUserId)
    );
  }

  private applyResourceCounters(
    ownerId: string,
    stageId: string,
    groupId: string,
    assetOwnerUserId: string,
    state: AppDTOs.ActivitySubEventResourceStateDTO | null
  ): void {
    if (ownerId !== this.groupMemberOwnerId(stageId, groupId)
      || assetOwnerUserId !== this.activityResourcesService.activeAssetOwnerUserId()) {
      return;
    }
    if (!state?.resourceMetricsByType) {
      return;
    }
    this.state.set(this.updateGroupResourceMetrics(
      this.state(),
      stageId,
      groupId,
      state.resourceMetricsByType
    ));
    this.emitGroupsUpdate(stageId, groupId);
    this.cdr.markForCheck();
  }

  protected readonly canManageGroups = computed<boolean>(() => {
    return this.viewModel().canManage === true;
  });

  private canInviteGroupMembers(group: ContractTypes.EventTournamentGroupDTO): boolean {
    return this.canManageGroups() && group.memberOwnerType !== 'event';
  }

  private canAddScoreToStage(stage: ContractTypes.EventTournamentStageDTO | null | undefined): boolean {
    return `${stage?.stageStatus ?? ''}`.trim().toUpperCase() === 'SR';
  }

  private activeUserId(): string {
    return this.userProfileStore.activeUserProfile()?.id?.trim() || this.userProfileStore.activeUserId().trim() || this.userProfileStore.getActiveUserId().trim();
  }

  private eventId(): string {
    const request = this.eventSubeventsStore.eventTournamentGroupsPopup();
    return `${request?.slotId ?? request?.eventId ?? ''}`.trim();
  }

  private requestEventId(): string {
    return `${this.eventSubeventsStore.eventTournamentGroupsPopup()?.eventId ?? ''}`.trim();
  }

  private requestSlotId(): string | null {
    const slotId = `${this.eventSubeventsStore.eventTournamentGroupsPopup()?.slotId ?? ''}`.trim();
    return slotId || null;
  }

  private stageById(stageId: string | null | undefined): ContractTypes.EventTournamentStageDTO | null {
    const id = `${stageId ?? ''}`.trim();
    if (!id) {
      return null;
    }
    return this.state()?.stages.find(stage => stage.subEventId === id) ?? null;
  }

  private groupById(
    stage: ContractTypes.EventTournamentStageDTO | null | undefined,
    groupId: string | null | undefined
  ): ContractTypes.EventTournamentGroupDTO | null {
    const id = `${groupId ?? ''}`.trim();
    if (!stage || !id) {
      return null;
    }
    return stage.groups[EventTournamentGroupsPopupConverter.groupPosition(stage, id)] ?? null;
  }

  private readonly leaderboardByGroup = computed(() => {
    const groups = new Map<string, ContractTypes.SubEventLeaderboardGroupState>();
    this.leaderboardState()?.groups.forEach(group => {
      if (!groups.has(group.groupId)) groups.set(group.groupId, group);
    });
    return groups;
  });

  private leaderboardGroup(groupId: string): ContractTypes.SubEventLeaderboardGroupState | null {
    return this.leaderboardByGroup().get(groupId) ?? null;
  }

  private membersForGroup(group: ContractTypes.EventTournamentGroupDTO): ContractTypes.SubEventLeaderboardMember[] {
    const leaderboardGroup = this.leaderboardGroup(group.id);
    if (leaderboardGroup?.members?.length) {
      return leaderboardGroup.members;
    }
    const memberCount = Math.max(2, Math.trunc(Number(leaderboardGroup?.memberCount ?? group.capacityMax) || 2));
    return Array.from({ length: memberCount }, (_, index) => ({
      id: `${group.id}-member-${index + 1}`,
      name: `Member ${index + 1}`
    }));
  }

  private readonly entryGroupId = computed(() => this.entryForm().groupId);
  private readonly entryMembers = computed(() => {
    const group = this.groupById(this.viewModel().selectedStage, this.entryGroupId());
    const members = group ? this.membersForGroup(group) : [];
    const byId = new Map<string, number>();
    members.forEach((member, index) => {
      if (!byId.has(member.id)) byId.set(member.id, index);
    });
    const [firstMemberId = '', secondMemberId = ''] = byId.keys();
    return { members, byId, firstMemberId, secondMemberId };
  });

  private entrySelectedMemberId(menu: 'score' | 'home' | 'away'): string {
    switch (menu) {
      case 'home':
        return this.entryForm().homeMemberId;
      case 'away':
        return this.entryForm().awayMemberId;
      case 'score':
      default:
        return this.entryForm().memberId;
    }
  }

  private entryMemberPalette(menu: 'score' | 'home' | 'away'): AppMenuPalette {
    const id = this.entrySelectedMemberId(menu);
    const index = this.entryMembers().byId.get(id);
    return index === undefined ? this.fallbackMemberPalette(id)
      : this.memberPalette(index);
  }

  private memberPalette(index: number): AppMenuPalette {
    return TOURNAMENT_MEMBER_PALETTES[index % TOURNAMENT_MEMBER_PALETTES.length];
  }

  private fallbackMemberPalette(memberId: string): AppMenuPalette {
    const hash = Array.from(memberId).reduce(
      (total, character) => ((total * 31) + character.codePointAt(0)!) >>> 0,
      0
    );
    return this.memberPalette(hash);
  }

  private memberNameForEntry(menu: 'score' | 'home' | 'away'): string {
    const selectedId = this.entrySelectedMemberId(menu);
    const { members, byId } = this.entryMembers();
    return members[byId.get(selectedId) ?? -1]?.name ?? 'Select member';
  }

  private recordValue(value: unknown): Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  }

  private entryMemberIdValue(value: unknown, fallback: string): string {
    const memberId = `${value ?? ''}`.trim();
    if (memberId && this.entryMembers().byId.has(memberId)) {
      return memberId;
    }
    return fallback;
  }

  private integerOrNull(value: unknown, nonNegative = false): number | null {
    if (value === '' || value === null || value === undefined) {
      return null;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return null;
    }
    const integer = Math.trunc(parsed);
    return nonNegative ? Math.max(0, integer) : integer;
  }

  private normalizeId(value: string | null | undefined): string {
    return `${value ?? ''}`.trim();
  }

  private openCreateGroupForm(stage: ContractTypes.EventTournamentStageDTO, event?: Event): void {
    event?.stopPropagation();
    if (!this.canManageGroups()) {
      return;
    }
    this.groupFormStageId.set(stage.subEventId);
    this.groupFormGroupId.set(null);
    this.groupForm.set({
      name: this.nextGroupName(stage),
      capacityMin: Math.max(0, Math.trunc(Number(stage.groups[0]?.capacityMin) || 4)),
      capacityMax: Math.max(0, Math.trunc(Number(stage.groups[0]?.capacityMax) || 7))
    });
    this.showGroupForm = true;
  }

  private openEditGroupForm(
    stage: ContractTypes.EventTournamentStageDTO,
    group: ContractTypes.EventTournamentGroupDTO,
    event?: Event
  ): void {
    event?.stopPropagation();
    if (!this.canManageGroups()) {
      return;
    }
    this.groupFormStageId.set(stage.subEventId);
    this.groupFormGroupId.set(group.id);
    this.groupForm.set({
      name: group.name,
      capacityMin: group.capacityMin,
      capacityMax: group.capacityMax
    });
    this.showGroupForm = true;
  }

  private confirmDeleteGroup(
    stage: ContractTypes.EventTournamentStageDTO,
    group: ContractTypes.EventTournamentGroupDTO
  ): void {
    if (!this.canManageGroups()) {
      return;
    }
    const request = this.handledRequest;
    this.dialogStore.open({
      title: 'confirmation.delete.tournament.group',
      message: `Delete ${group.name}?`,
      cancelLabel: 'cancel',
      confirmLabel: 'delete',
      busyConfirmLabel: 'payment.cards.delete.busy',
      confirmTone: 'danger',
      failureMessage: 'event.tournament.group.delete.error',
      onConfirm: async () => {
        if (!this.currentStageRequest(request, stage.subEventId)) return;
        this.isMutating.set(true);
        try {
          const nextState = await this.eventsService.deleteTournamentGroup({
            actorUserId: this.activeUserId(),
            eventId: this.requestEventId(),
            slotId: this.requestSlotId(),
            subEventId: stage.subEventId,
            groupId: group.id
          });
          if (!this.currentStageRequest(request, stage.subEventId)) return;
          if (nextState) {
            this.state.set(this.mergeGroupsState(this.state(), nextState));
            this.selectedStageId.set(stage.subEventId);
            const nextGroup = this.state()?.stages.find(item => item.subEventId === stage.subEventId)?.groups[0] ?? null;
            this.selectedGroupId = nextGroup?.id ?? null;
            this.openGroupIds.set(nextGroup ? [nextGroup.id] : []);
            this.leaderboardState.set(null);
            await this.loadGroupsForStage(stage.subEventId);
          }
        } finally {
          if (this.currentStageRequest(request, stage.subEventId)) {
            this.isMutating.set(false);
            this.cdr.markForCheck();
          }
        }
      }
    });
  }

  private emitGroupsUpdate(stageId: string, changedGroupId?: string): void {
    const stage = this.stageById(stageId);
    if (!stage) return;
    const groupsCount = stage.groups.length;
    if (changedGroupId && stageId === this.selectedStageId()) this.patchGroupRow(changedGroupId);
    const groupsPending = EventTournamentGroupsPopupConverter.stagePendingTotal(stage, this.viewModel().mode);
    const stagePendingKey = [
      this.requestEventId(),
      this.requestSlotId() ?? '',
      stageId
    ].join(':');
    const previousGroupsPending = this.emittedStagePendingByKey.get(stagePendingKey);
    this.emittedStagePendingByKey.set(stagePendingKey, groupsPending);
    this.eventSubeventsStore.emitEventTournamentGroupsUpdate({
      eventId: this.requestEventId(),
      slotId: this.requestSlotId(),
      stageId,
      groupsCount,
      groupsPending,
      groupsPendingDelta: previousGroupsPending == null ? 0 : groupsPending - previousGroupsPending
    });
  }

  private openResourcePopup(
    type: SubEventResourceFilter,
    stage: ContractTypes.EventTournamentStageDTO,
    group: ContractTypes.EventTournamentGroupDTO,
    event?: Event
  ): void {
    event?.stopPropagation();
    const isMembersPopup = type === 'Members';
    const parentTitle = `${this.state()?.title ?? ''}`.trim();
    const stageTitle = stage.title.trim();
    const groupLabel = `${group.name ?? ''}`.trim();
    if (isMembersPopup) {
      const memberOwnerType = group.memberOwnerType === 'event' ? 'event' : 'group';
      const memberOwnerId = `${group.memberOwnerId ?? ''}`.trim()
        || this.groupMemberOwnerId(stage.subEventId, group.id);
      const request = this.handledRequest;
      void this.activitiesStore.ensureEventMembersPopupLoaded();
      this.memberMenuStore.requestActivitiesNavigation({
        type: 'members',
        ownerId: memberOwnerId,
        ownerType: memberOwnerType,
        parentOwnerId: this.eventId(),
        parentOwnerType: 'event',
        eventId: this.eventId(),
        subEventId: stage.subEventId,
        subtitle: groupLabel || stageTitle || parentTitle || 'Members',
        canManage: this.canInviteGroupMembers(group),
        viewOnly: !this.canInviteGroupMembers(group),
        acceptedMembers: group.membersAccepted,
        pendingMembers: group.membersPending,
        capacityTotal: group.capacityMax,
        metricIdentity: WorkspaceChatRowConverter.smartListKeyForIdentity(
          'groupSubEvent',
          memberOwnerId,
          memberOwnerId
        ),
        onMembersChanged: members => {
          if (this.currentStageRequest(request, stage.subEventId)) {
            this.syncGroupMembersFromPopup(stage.subEventId, group.id, members);
          }
        }
      });
      return;
    }
    this.resourcePopupStore.requestSubEventResourcePopup({
      type,
      ownerId: this.groupMemberOwnerId(stage.subEventId, group.id),
      parentTitle,
      subEventId: stage.subEventId,
      viewOnly: group.viewerAccepted !== true,
      popupHeader: {
        title: ActivityUtils.joinDistinctResourcePopupHeaderLabels([parentTitle, stageTitle, groupLabel]) || 'event',
        subtitle: ActivityResourceBuilder.assetRequestTimeframeLabel(stage.startAt.trim(), stage.endAt.trim()) || null
      },
      subEventHeader: {
        name: stage.title,
        title: stage.title,
        description: stage.description,
        location: stage.location,
        startAt: stage.startAt,
        endAt: stage.endAt
      },
      group: {
        id: group.id,
        groupLabel: group.name,
        source: group.source,
        memberOwnerId: group.memberOwnerId,
        memberOwnerType: group.memberOwnerType,
        accepted: group.membersAccepted,
        pending: group.membersPending,
        capacityMin: group.capacityMin,
        capacityMax: group.capacityMax,
        canManage: group.viewerAccepted === true
      }
    });
  }

  private syncGroupMembersFromPopup(
    stageId: string,
    groupId: string,
    members: readonly ContractTypes.ActivityMemberDTO[]
  ): void {
    let accepted = 0;
    let pending = 0;
    members.forEach(member => {
      if (member.status === 'accepted') accepted++;
      if (member.status === 'pending') pending++;
    });
    this.state.set(this.updateGroupCounts(this.state(), stageId, groupId, accepted, pending));
    this.emitGroupsUpdate(stageId, groupId);
    void this.loadLeaderboardForStage(stageId);
    this.cdr.markForCheck();
  }

  private syncGroupMemberSummaryFromSignal(
    memberOwnerId: string,
    accepted: number,
    pending: number
  ): void {
    const owner = this.eventId();
    const stage = this.state()?.stages.find(item =>
      EventTournamentGroupsPopupConverter.memberGroup(item, memberOwnerId, `${owner}:${item.subEventId}:`)
    );
    if (!stage) return;
    const group = EventTournamentGroupsPopupConverter.memberGroup(stage, memberOwnerId, `${owner}:${stage.subEventId}:`)!;
    this.state.set(this.updateGroupCounts(
      this.state(), stage.subEventId, group.id,
      Math.max(0, Math.trunc(Number(accepted) || 0)),
      Math.max(0, Math.trunc(Number(pending) || 0))
    ));
    this.emitGroupsUpdate(stage.subEventId, group.id);
    this.cdr.markForCheck();
  }

  private groupMemberOwnerId(stageId: string, groupId: string): string {
    const ownerId = this.eventId();
    const normalizedStageId = this.normalizeId(stageId);
    const normalizedGroupId = this.normalizeId(groupId);
    return ownerId && normalizedStageId && normalizedGroupId
      ? `${ownerId}:${normalizedStageId}:${normalizedGroupId}`
      : normalizedGroupId;
  }

  private groupResourceScope(
    ownerId: string | null | undefined,
    stageId: string | null | undefined
  ): { stage: ContractTypes.EventTournamentStageDTO; group: ContractTypes.EventTournamentGroupDTO } | null {
    const normalizedOwnerId = this.normalizeId(ownerId);
    const normalizedStageId = this.normalizeId(stageId);
    if (!normalizedOwnerId || !normalizedStageId) {
      return null;
    }
    const stage = this.stageById(normalizedStageId);
    const prefix = `${this.eventId()}:${normalizedStageId}:`;
    const group = normalizedOwnerId.startsWith(prefix)
      ? this.groupById(stage, normalizedOwnerId.slice(prefix.length)) : null;
    return stage && group ? { stage, group } : null;
  }

  private applyResourceMemberDeltaSync(sync: ActivityResourceMemberDeltaSyncState): void {
    const match = this.groupResourceScope(sync.ownerId, sync.subEventId);
    const acceptedDelta = Math.trunc(Number(sync.acceptedMemberDelta) || 0);
    const pendingDelta = Math.trunc(Number(sync.pendingMemberDelta) || 0);
    const capacityMinDelta = Math.trunc(Number(sync.capacityMinDelta) || 0);
    const capacityMaxDelta = Math.trunc(Number(sync.capacityMaxDelta) || 0);
    if (
      !match
      || (
        acceptedDelta === 0
        && pendingDelta === 0
        && capacityMinDelta === 0
        && capacityMaxDelta === 0
      )
    ) {
      return;
    }
    const nextState = EventTournamentGroupsPopupConverter.withResourceMetricDeltas(
      this.state(),
      match.stage.subEventId,
      match.group.id,
      sync.resourceType,
      {
        accepted: acceptedDelta,
        pending: pendingDelta,
        capacityMin: capacityMinDelta,
        capacityMax: capacityMaxDelta
      }
    );
    if (nextState === this.state()) {
      return;
    }
    this.state.set(nextState);
    this.emitGroupsUpdate(match.stage.subEventId, match.group.id);
    this.cdr.markForCheck();
  }

  private updateGroupCounts(
    state: ContractTypes.EventTournamentGroupsStateDTO | null,
    stageId: string,
    groupId: string,
    accepted: number,
    pending: number
  ): ContractTypes.EventTournamentGroupsStateDTO | null {
    return EventTournamentGroupsPopupConverter.updateGroupMetrics(state, stageId, groupId, () => ({
      membersAccepted: Math.max(0, accepted), membersPending: Math.max(0, pending)
    }));
  }

  private updateGroupResourceMetrics(
    state: ContractTypes.EventTournamentGroupsStateDTO | null,
    stageId: string,
    groupId: string,
    metricsByType: Partial<Record<AssetType, AppDTOs.SubEventResourceMetricDTO>>
  ): ContractTypes.EventTournamentGroupsStateDTO | null {
    if (!state) {
      return null;
    }
    const resourceMetricsByType = Object.fromEntries(TOURNAMENT_RESOURCE_TYPES.map(type => {
      const metric = metricsByType[type];
      return [type, {
        accepted: Math.max(0, Math.trunc(Number(metric?.accepted) || 0)),
        pending: Math.max(0, Math.trunc(Number(metric?.pending) || 0)),
        capacityMin: Math.max(0, Math.trunc(Number(metric?.capacityMin) || 0)),
        capacityMax: Math.max(0, Math.trunc(Number(metric?.capacityMax) || 0))
      }];
    }));
    return EventTournamentGroupsPopupConverter.updateGroupMetrics(state, stageId, groupId, () => ({ resourceMetricsByType }));
  }

  private openEntryForm(
    stage: ContractTypes.EventTournamentStageDTO,
    group: ContractTypes.EventTournamentGroupDTO,
    event?: Event
  ): void {
    event?.stopPropagation();
    if (!this.canManageGroups() || !this.canAddScoreToStage(stage)) {
      return;
    }
    // Real rosters are nonempty here. Before a roster arrives the group
    // provides at least two placeholder seats.
    const [first, second = first] = this.membersForGroup(group);
    this.entryForm.set({
      groupId: group.id,
      memberId: first.id,
      scoreValue: null,
      homeMemberId: first.id,
      awayMemberId: second.id,
      homeScore: null,
      awayScore: null,
      note: ''
    });
    this.selectedStageId.set(stage.subEventId);
    this.selectedGroupId = group.id;
    this.setOpenGroup(group.id);
    this.showEntryForm = true;
  }

  private nextGroupName(stage: ContractTypes.EventTournamentStageDTO): string {
    const index = stage.groups.length;
    return `Group ${String.fromCharCode(65 + (index % 26))}`;
  }

  private emptyGroupForm(): GroupFormModel {
    return {
      name: '',
      capacityMin: 4,
      capacityMax: 7
    };
  }

  private emptyEntryForm(): TournamentEntryFormModel {
    return {
      groupId: '',
      memberId: '',
      scoreValue: null,
      homeMemberId: '',
      awayMemberId: '',
      homeScore: null,
      awayScore: null,
      note: ''
    };
  }

  private resetState(): void {
    this.loadSequence += 1;
    this.leaderboardSequence += 1;
    this.state.set(null);
    this.selectedStageId.set(null);
    this.selectedGroupId = null;
    this.openGroupIds.set([]);
    this.isLoading = false;
    this.isMutating.set(false);
    this.loadError = '';
    this.leaderboardState.set(null);
    this.leaderboardLoading = false;
    this.groupTabs.set({});
    this.detailMemberByGroupId.set({});
    this.emittedStagePendingByKey.clear();
    this.closeGroupForm();
    this.closeEntryForm();
  }
}
