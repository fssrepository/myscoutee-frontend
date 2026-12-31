import { FeedbackSummaryComponent } from './feedback-summary.component';
import { patchVisibleRowById } from '../../smart-list-row';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import * as FeedbackContracts from '../../../core/contracts/feedback/feedback.interface';
import { FeedbackService } from '../../../core/base/services/feedback/feedback.service';
import {
  UiDateUtils,
  FormFlowComponent,
  IndicatorComponent,
  LazyBgImageDirective,
  type FormFlowSaveEvent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  InfoCardComponent,
  PopupComponent,
  SmartListComponent,
  type InfoCardData,
  type CardMenuActionEvent,
  type CardMenuAction,
  type ListQuery,
  type PageResult,
  type PopupControl,
  type PopupMenuSelectEvent,
  type PopupModel,
  type SmartListConfig,
  type SmartListLoadPage,
  DialogStore,
  type DialogConfig
} from '@fssrepository/myscoutee-components';
import { FeedbackStore, type FeedbackCounterSnapshot } from '../../context/stores/feedback/feedback.store';
import { CampaignsStore } from '../../context/stores/activity/campaigns.store';
import { GroupWorkspaceContextService } from '../../../core/base/services/groups/group-workspace-context.service';
import {
  Component,
  OnDestroy,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  CommonModule
} from '@angular/common';
import {
  FormsModule
} from '@angular/forms';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  from
} from 'rxjs';

import { FeedbackFormFlowConverter, FeedbackFilterMenuConverter, FeedbackInfoCardConverter, FeedbackListPresentationConverter, FeedbackOrganizerCarouselSectionConverter, FeedbackOrganizerInfoCardConverter, FeedbackOrganizerItemConverter, FeedbackOrganizerMessageGroupConverter, type FeedbackFilterMenuContext, type FeedbackOrganizerCarouselSectionData } from '../..';
import type { FeedbackListFilter } from '../../../core/common/workspace-constants';
import { WorkspaceUserProfileStore } from '../../context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { MemberMenuStore } from '../../context/stores/app/member-menu.store';
import { ActivitiesPopupStore } from '../../context/stores/activity/activities-popup.store';

type FeedbackStackedPopupMode = 'feedbackCounts' | 'feedbackNote' | 'organizerFeedback' | null;

interface FeedbackListFilters {
  campaignId?: string | null;
  filter: FeedbackListFilter;
  userId: string;
}

type FeedbackMenuContext = FeedbackFilterMenuContext | {
  menu: 'info-card';
  card: InfoCardData;
  action: CardMenuAction;
};

type FeedbackDialogAction = 'remove' | 'restore';

interface FeedbackDialogContent extends Omit<DialogConfig, 'onConfirm' | 'onCancel'> {}

@Component({
  selector: 'app-feedback-popup',
  standalone: true,
  imports: [FeedbackSummaryComponent,
    CommonModule,
    FormsModule,
    LazyBgImageDirective,
    MatIconModule,
    FormFlowComponent,
    IndicatorComponent,
    PopupComponent,
    SmartListComponent,
    InfoCardComponent, I18nPipe
  ],
  templateUrl: './feedback-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './feedback-popup.component.scss'
})
export class FeedbackPopupComponent implements OnDestroy {
  private readonly i18n = inject(I18nService);

  private readonly feedbackService = inject(FeedbackService);
  private readonly feedbackStore = inject(FeedbackStore);
  private readonly campaigns = inject(CampaignsStore);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly memberMenuStore = inject(MemberMenuStore);
  private readonly activitiesPopupStore = inject(ActivitiesPopupStore);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private readonly dialogStore = inject(DialogStore);
  private unregisterExplanationContext: (() => void) | null = null;
  private explanationContextActive = false;
  private lastHandledNavigatorFeedbackRequestMs = 0;
  private feedbackRealtimeContextKey = '';
  private feedbackPendingCounter: number | null | undefined;
  private feedbackRealtimeCounters: FeedbackCounterSnapshot | undefined;
  private feedbackRealtimeRefreshInFlight = false;
  private feedbackRealtimeRefreshQueued = false;
  protected readonly isPopupOpen = this.feedbackStore.listOpen;
  protected readonly stackedPopupMode = signal<FeedbackStackedPopupMode>(null);
  protected readonly isStackedPopupOpen = computed(() => this.stackedPopupMode() !== null);
  protected readonly feedbackListFilter = signal<FeedbackListFilter>('pending');
  protected readonly feedbackListSubmitMessage = signal('');
  private readonly selection = signal<FeedbackContracts.FeedbackQueryDto | null>(null);
  protected readonly organizerFeedbackStatDto = signal<FeedbackContracts.FeedbackStatDto | null>(null);
  protected readonly organizerFeedbackStatLoading = signal(false);
  protected readonly feedbackNoteForm = signal({ eventId: '', text: '' });
  protected readonly feedbackNoteSubmitted = signal(false);
  protected readonly feedbackNoteSubmitMessage = signal('');
  protected readonly feedbackNoteSaving = signal(false);
  private readonly feedbackPageResult = signal<FeedbackContracts.FeedbackPageResultDto | null>(null);
  protected readonly feedbackDetailDto = signal<FeedbackContracts.FeedbackDetailDto | null>(null);
  protected readonly feedbackDetailValue = signal<FeedbackContracts.FeedbackDetailDto>(
    new FeedbackContracts.FeedbackDetailDto()
  );
  protected readonly feedbackDetailLoading = signal(false);
  protected readonly feedbackSubmitting = signal(false);
  protected readonly feedbackSubmitMessage = signal('');
  protected readonly feedbackSubmitted = signal(false);
  protected readonly hasFeedbackCards = computed(() => (this.feedbackDetailDto()?.cards.length ?? 0) > 0);
  private readonly feedbackFilterCountDelta = signal<Partial<Record<FeedbackListFilter, number>>>({});

  protected readonly feedbackFilterMenu = computed(() => FeedbackFilterMenuConverter.convert({
    result: this.feedbackPageResult(),
    activeFilter: this.feedbackListFilter(),
    counts: this.campaigns.feedbackCampaign() ? undefined : this.feedbackStore.counters(),
    delta: this.feedbackFilterCountDelta()
  }));
  protected readonly selectedOrganizerFeedbackItem = computed(() => FeedbackOrganizerItemConverter.convert(
    this.selection()?.eventId ?? '', { result: this.feedbackPageResult() }
  ));
  protected readonly selectedOrganizerFeedbackInfoCard = computed<InfoCardData | null>(() => {
    const item = this.selectedOrganizerFeedbackItem();
    return item ? FeedbackOrganizerInfoCardConverter.convert(item, { showAction: false }) : null;
  });
  protected readonly organizerFeedbackMessageGroups = computed(() =>
    FeedbackOrganizerMessageGroupConverter.convert({
      result: this.feedbackPageResult(),
      eventId: this.selection()?.eventId ?? ''
    })
  );
  protected readonly organizerFeedbackCarouselIndex = signal(0);
  protected readonly organizerFeedbackCarouselSections = computed<FeedbackOrganizerCarouselSectionData[]>(() =>
    FeedbackOrganizerCarouselSectionConverter.convert({
      stat: this.organizerFeedbackStatDto()
    })
  );
  protected readonly organizerFeedbackActiveCarouselSection = computed<FeedbackOrganizerCarouselSectionData | null>(() => {
    const sections = this.organizerFeedbackCarouselSections();
    if (sections.length === 0) {
      return null;
    }
    return sections[this.organizerFeedbackCarouselIndex()] ?? sections[0];
  });

  protected feedbackSmartListQuery: Partial<ListQuery<FeedbackListFilters>> = {
    filters: {
      filter: 'pending',
      userId: ''
    }
  };

  @ViewChild('feedbackSmartList')
  private feedbackSmartList?: SmartListComponent<InfoCardData, FeedbackListFilters>;

  protected readonly feedbackSmartListLoadPage: SmartListLoadPage<
    InfoCardData,
    FeedbackListFilters
  > = (query, context) => from(this.loadFeedbackPage(query, context?.signal));

  protected readonly feedbackSmartListConfig: SmartListConfig<
    InfoCardData,
    FeedbackListFilters
  > = {
    pageSize: 12,
    defaultView: 'list',
    headerProgress: {
      enabled: true,
      state: () => this.runtimeStore.isDataSourceAvailable() ? 'active' : 'inactive'
    },
    emptyLabel: 'feedback.list.title',
    emptyDescription: (query) => FeedbackListPresentationConverter.convert({
      result: this.feedbackPageResult(),
      filter: query.filters?.filter ?? 'pending'
    }).emptyDescription,
    showStickyHeader: true,
    groupBy: (item, query) => FeedbackInfoCardConverter.serviceItem(item)
      ? UiDateUtils.weekdayMonthDayYearLabel(new Date(item.dateIso!))
      : FeedbackListPresentationConverter.convert({
      result: this.feedbackPageResult(),
      itemId: item.id,
      filter: query.filters?.filter ?? this.feedbackListFilter()
    }).groupLabel,
    listLayout: 'card-grid',
    desktopColumns: 3,
    snapMode: 'mandatory',
    scrollPaddingTop: '2.6rem',
    stickyHeaderClass: 'feedback-sticky-header',
    containerClass: {
      'experience-card-list': true,
      'assets-card-list': true,
      'feedback-event-list': true
    },
    trackBy: (_index, item) => item.id
  };

  protected readonly feedbackPopupModel = computed<PopupModel<FeedbackMenuContext>>(() => {
    return {
      title: 'feedback.list.title',
      subtitle: this.campaigns.feedbackCampaign()?.title ?? '',
      onAction: event => { if (event.action.id === 'campaign-filter') void this.campaigns.open(c => this.campaigns.feedbackCampaign.set(c), this.campaigns.feedbackCampaign()?.id); },
      ariaLabel: 'feedback.list.title',
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerControls: this.feedbackPopupHeaderControls(),
      onClose: event => this.closePopup(event),
      onMenuSelect: event => this.onFeedbackPopupMenuSelect(event)
    };
  });

  protected readonly feedbackPopupZIndex: number = 12500;

  protected readonly feedbackStackedPopupModel = computed<PopupModel<FeedbackMenuContext>>(() => {
    this.i18n.revision();
    const isFullHeight = this.stackedPopupMode() === 'feedbackCounts'
      || this.stackedPopupMode() === 'organizerFeedback';
    return {
      title: this.feedbackStackedPopupTitle(),
      subtitle: this.feedbackStackedPopupSubtitle(),
      ariaLabel: this.feedbackStackedPopupTitle(),
      closeAriaLabel: 'close',
      size: isFullHeight ? 'wide' : 'default',
      height: isFullHeight ? 'full' : 'auto',
      headerTone: 'accent',
      bodyLayout: isFullHeight ? 'fill' : 'default',
      backdropTone: 'dim',
      onClose: event => this.closeStackedPopup(event)
    };
  });

  protected readonly feedbackStackedPopupZIndex: number = 12600;

  private feedbackPopupHeaderControls(): PopupControl<FeedbackMenuContext>[] {
    const filterMenu = this.feedbackFilterMenu();
    return [...(this.workspace.isWork() ? [{ id: 'campaign-filter', icon: 'campaign', ariaLabel: 'campaign.select', palette: 'blue' as const,
      counter: this.campaigns.feedbackCampaign() ? 1 : 0, active: !!this.campaigns.feedbackCampaign() }] : []), {
      kind: 'menu',
      id: 'feedback-filter',
      trigger: filterMenu.trigger,
      items: filterMenu.items as readonly AppMenuItem<string, FeedbackMenuContext>[],
    }];
  }

  private feedbackStackedPopupTitle(): string {
    switch (this.stackedPopupMode()) {
      case 'feedbackCounts':
        return 'feedback.list.title';
      case 'organizerFeedback':
        return this.i18n.translate('own.feedback');
      default:
        return this.i18n.translate('organizer.feedback');
    }
  }

  private feedbackStackedPopupSubtitle(): string | null {
    if (this.stackedPopupMode() !== 'feedbackCounts' && this.stackedPopupMode() !== 'organizerFeedback') {
      return null;
    }
    return this.feedbackCurrentEventTitle();
  }

  private onFeedbackPopupMenuSelect(event: PopupMenuSelectEvent<FeedbackMenuContext>): void {
    this.onFeedbackMenuSelect(event.itemSelect);
  }

  protected onFeedbackMenuSelect(event: AppMenuItemSelectEvent<string, FeedbackMenuContext>): void {
    if (event.context?.menu !== 'filter') {
      return;
    }
    this.selectFeedbackListFilter(event.context.filter, event.sourceEvent);
  }

  protected onFeedbackDispatchedMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const context = event.context as FeedbackMenuContext | undefined;
    if (context?.menu !== 'info-card') {
      return;
    }
    this.onFeedbackCardMenuAction(context.card, {
      id: context.card.id,
      actionId: context.action.id,
      action: context.action,
      card: context.card
    });
  }

  constructor() {
    effect(() => {
      const changed = this.feedbackStore.changed();
      if (changed?.userId === this.activeUserId() && this.isPopupOpen()) untracked(() => this.queueFeedbackRealtimeRefresh());
    });
    effect(() => {
      this.setExplanationContext(this.isPopupOpen());
    });

    effect(() => {
      const request = this.memberMenuStore.navigatorFeedbackRequest();
      if (!request || request.updatedMs <= this.lastHandledNavigatorFeedbackRequestMs) {
        return;
      }
      this.lastHandledNavigatorFeedbackRequestMs = request.updatedMs;
      this.memberMenuStore.clearNavigatorFeedbackRequest();
      this.openPopup();
    });

    effect(() => {
      const filter = this.feedbackListFilter();
      const userId = this.userProfileStore.activeUserId().trim();
      const campaignId = this.campaigns.feedbackCampaign()?.id ?? null;
      const currentFilters = this.feedbackSmartListQuery.filters;
      if (currentFilters?.userId !== userId) {
        this.closeStackedPopup();
        this.feedbackPageResult.set(null);
        this.feedbackListSubmitMessage.set('');
      }
      if (currentFilters?.campaignId === campaignId && currentFilters?.filter === filter && currentFilters?.userId === userId) {
        return;
      }

      this.feedbackSmartListQuery = {
        filters: {
          filter,
          campaignId,
          userId
        }
      };
    });

    effect(() => {
      const sections = this.organizerFeedbackCarouselSections();
      const currentIndex = this.organizerFeedbackCarouselIndex();
      if (sections.length === 0) {
        if (currentIndex !== 0) {
          this.organizerFeedbackCarouselIndex.set(0);
        }
        return;
      }
      if (currentIndex >= sections.length) {
        this.organizerFeedbackCarouselIndex.set(sections.length - 1);
      }
    });

    effect(() => {
      const isOpen = this.isPopupOpen();
      const userId = this.activeUserId();
      const counters = this.feedbackStore.counters();
      const pending = counters.attention;
      const contextKey = `${isOpen ? 'open' : 'closed'}:${userId}`;
      const pendingChanged = this.feedbackPendingCounter !== pending;
      this.feedbackPendingCounter = pending;
      if (contextKey !== this.feedbackRealtimeContextKey) {
        this.feedbackRealtimeContextKey = contextKey;
        this.feedbackRealtimeCounters = counters;
        return;
      }
      if (!isOpen || !userId || (counters === this.feedbackRealtimeCounters && !pendingChanged)) {
        this.feedbackRealtimeCounters = counters;
        return;
      }
      this.feedbackRealtimeCounters = counters;
      this.queueFeedbackRealtimeRefresh();
    });
  }

  ngOnDestroy(): void {
    this.clearExplanationContext();
  }

  private queueFeedbackRealtimeRefresh(): void {
    if (!this.isPopupOpen()) {
      return;
    }
    if (this.feedbackRealtimeRefreshInFlight) {
      this.feedbackRealtimeRefreshQueued = true;
      return;
    }
    const smartList = this.feedbackSmartList;
    if (!smartList) {
      return;
    }
    this.feedbackRealtimeRefreshInFlight = true;
    void smartList.refreshVisibleItems()
      .catch(() => undefined)
      .finally(() => {
        this.feedbackRealtimeRefreshInFlight = false;
        if (!this.feedbackRealtimeRefreshQueued) {
          return;
        }
        this.feedbackRealtimeRefreshQueued = false;
        this.queueFeedbackRealtimeRefresh();
      });
  }

  protected openPopup(): void {
    this.feedbackListFilter.set('pending');
    this.feedbackListSubmitMessage.set('');
    this.closeStackedPopup();
    this.feedbackPageResult.set(null);
    this.feedbackFilterCountDelta.set({});
    this.isPopupOpen.set(true);
  }

  private setExplanationContext(isOpen: boolean): void {
    if (this.explanationContextActive === isOpen) {
      return;
    }
    this.clearExplanationContext();
    if (isOpen) {
      this.explanationContextActive = true;
      this.unregisterExplanationContext = this.explanationGuide.registerContext('feedback');
    }
  }

  private clearExplanationContext(): void {
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
    this.explanationContextActive = false;
  }

  protected closePopup(event?: Event): void {
    event?.stopPropagation();
    this.closeStackedPopup();
    this.isPopupOpen.set(false);
  }

  protected closeStackedPopup(event?: Event): void {
    event?.stopPropagation();
    this.stackedPopupMode.set(null);
    this.selection.set(null);
    this.organizerFeedbackStatDto.set(null);
    this.organizerFeedbackStatLoading.set(false);
  }

  private selectFeedbackListFilter(filter: FeedbackListFilter, event?: Event): void {
    event?.stopPropagation();
    this.feedbackListFilter.set(filter);
    this.closeStackedPopup();
  }

  protected readonly feedbackCurrentEventTitle = computed(() =>
    this.feedbackPageResult()?.eventTitleById(this.selection()?.eventId ?? '') ?? 'this event'
  );

  private openSelection(eventId: string, mode: NonNullable<FeedbackStackedPopupMode>) {
    const selection = { eventId: eventId.trim(), userId: this.activeUserId() };
    this.selection.set(selection);
    this.stackedPopupMode.set(mode);
    return selection;
  }

  private isCurrent(selection: FeedbackContracts.FeedbackQueryDto): boolean {
    return this.selection() === selection && selection.userId === this.activeUserId();
  }

  private completeEmptyFeedbackDetail(title: string): void {
    this.feedbackListSubmitMessage.set(`${title} is already in Feedbacked.`);
    this.feedbackListFilter.set('feedbacked');
    this.closeStackedPopup();
  }

  private openFeedbackNotePopup(item: FeedbackContracts.FeedbackDto, event?: Event): void {
    event?.stopPropagation();
    this.openSelection(item.eventId, 'feedbackNote');
    this.feedbackNoteSaving.set(false);
    this.feedbackNoteForm.set({
      eventId: item.eventId,
      text: this.feedbackPageResult()?.state.organizerNotesByEventId[item.eventId]?.trim() ?? ''
    });
    this.feedbackNoteSubmitted.set(false);
    this.feedbackNoteSubmitMessage.set('');
  }

  protected readonly canSubmitFeedbackNote = computed<boolean>(() => !this.feedbackNoteSaving() && this.feedbackNoteForm().text.trim().length >= 8);

  private applyFeedbackNoteSubmitted(eventId: string, text: string): void {
    this.feedbackPageResult.update(result => result?.patchOrganizerNote(eventId, text) ?? null);
    this.feedbackNoteSubmitted.set(true);
    const message = `Organizer feedback saved for ${this.feedbackCurrentEventTitle()}.`;
    this.feedbackNoteSubmitMessage.set(message);
    this.feedbackListSubmitMessage.set(message);
  }

  private patchFeedbackItem(
    pageResult: FeedbackContracts.FeedbackPageResultDto,
    before: FeedbackContracts.FeedbackDto,
    after: FeedbackContracts.FeedbackDto
  ): void {
    const delta = pageResult.filterCountDelta(before, after);
    this.feedbackFilterCountDelta.update(current => ({
      ...current,
      'own-events': (current['own-events'] ?? 0) + delta['own-events'],
      pending: (current.pending ?? 0) + delta.pending,
      feedbacked: (current.feedbacked ?? 0) + delta.feedbacked,
      removed: (current.removed ?? 0) + delta.removed
    }));
    this.feedbackPageResult.set(pageResult.patchItem(after));
    this.feedbackStore.applyCounterDelta(delta);
    this.feedbackPendingCounter = this.feedbackStore.counters().attention;
    this.feedbackRealtimeCounters = this.feedbackStore.counters();
  }

  protected onFeedbackCardPrimaryAction(card: InfoCardData): void {
    const service = FeedbackInfoCardConverter.serviceItem(card);
    if (service) { void this.feedbackStore.openDetail(service.item, service.received); return; }
    const item = this.feedbackPageResult()?.itemById(card.id) ?? null;
    if (!item) {
      return;
    }
    if (item.isOwnEvent) {
      void this.openOrganizerFeedback(item.eventId);
      return;
    }
    void this.startFeedback(item);
  }

  protected onFeedbackCardMenuAction(card: InfoCardData, event: CardMenuActionEvent<InfoCardData>): void {
    const service = FeedbackInfoCardConverter.serviceItem(card);
    if (service) {
      if (!service.received && (event.actionId === 'removeFeedback' || event.actionId === 'restoreFeedback')) {
        const action = event.actionId === 'removeFeedback' ? 'remove' : 'restore';
        this.openFeedbackDialog(this.feedbackDialogContent(action), () => this.feedbackStore.action(service.item, { action }));
      } else { void this.feedbackStore.openDetail(service.item, service.received); }
      return;
    }
    const item = this.feedbackPageResult()?.itemById(card.id) ?? null;
    if (!item) {
      return;
    }
    if (item.isOwnEvent) {
      return;
    }
    if (event.actionId === 'startFeedback') {
      void this.startFeedback(item);
      return;
    }
    if (event.actionId === 'removeFeedback' || event.actionId === 'restoreFeedback') {
      const action = event.actionId === 'removeFeedback' ? 'remove' : 'restore';
      this.openFeedbackDialog(this.feedbackDialogContent(action), async userId => {
        await this.feedbackService[action](userId, item.eventId);
        if (userId !== this.activeUserId()) return;
        const result = this.feedbackPageResult();
        const current = result?.itemById(item.eventId);
        if (!result || !current) return;
        const removing = action === 'remove';
        this.patchFeedbackItem(result, current, removing ? result.removeItem(current) : result.restoreItem(current));
        this.feedbackListSubmitMessage.set(removing
          ? `${current.title} moved to Removed without feedback.`
          : `${current.title} moved back to Pending.`);
        this.removeVisibleFeedbackItem(item.eventId);
      });
      return;
    }
    if (event.actionId === 'viewSubmittedFeedback') {
      void this.openSubmittedFeedback(item);
      return;
    }
    this.openFeedbackNotePopup(item);
  }

  private async openSubmittedFeedback(item: FeedbackContracts.FeedbackDto): Promise<void> {
    if (!item.isFeedbacked) {
      return;
    }
    const userId = this.activeUserId();
    await this.activitiesPopupStore.ensureFeedbackRatedDetailPopupLoaded();
    if (userId !== this.activeUserId() || !this.isPopupOpen()) return;
    this.activitiesPopupStore.openFeedbackRatedDetail({
      userId,
      eventId: item.eventId,
      eventTitle: item.title
    });
  }

  private openFeedbackDialog(
    content: FeedbackDialogContent,
    confirm: (userId: string) => Promise<void>
  ): void {
    const userId = this.activeUserId();
    this.dialogStore.open({
      ...content,
      onConfirm: async () => {
        if (userId === this.activeUserId()) await confirm(userId);
      }
    });
  }

  private feedbackDialogContent(
    action: FeedbackDialogAction
  ): FeedbackDialogContent {
    if (action === 'remove') {
      return {
        title: 'feedback.confirm.remove.title',
        message: 'feedback.confirm.remove.message',
        warningMessage: 'feedback.confirm.remove.warning',
        confirmLabel: 'remove',
        busyConfirmLabel: 'removing',
        confirmTone: 'danger',
        failureMessage: 'feedback.confirm.remove.failure'
      };
    }
    return {
      title: 'feedback.confirm.restore.title',
      message: 'feedback.confirm.restore.message',
      confirmLabel: 'restore.feedback',
      busyConfirmLabel: 'restoring',
      confirmTone: 'accent',
      failureMessage: 'feedback.confirm.restore.failure'
    };
  }

  private removeVisibleFeedbackItem(eventId: string): void {
    const smartList = this.feedbackSmartList;
    const normalizedEventId = eventId.trim();
    if (!smartList) {
      return;
    }
    smartList.removeVisibleItemByIdentity(normalizedEventId);
  }

  private async loadFeedbackPage(
    query: ListQuery<FeedbackListFilters>, signal?: AbortSignal
  ): Promise<PageResult<InfoCardData>> {
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 1));
    const filter = query.filters?.filter ?? this.feedbackListFilter();
    const normalizedUserId = (query.filters?.userId?.trim() || this.activeUserId()).trim();
    if (!normalizedUserId) {
      this.feedbackPageResult.set(null);
      return { items: [], total: 0 };
    }
    const request = { userId: normalizedUserId, campaignId: query.filters?.campaignId, filter, page, pageSize };
    const pageResult = await this.feedbackService.loadPage(request);
    if (signal?.aborted || this.activeUserId() !== normalizedUserId || this.feedbackListFilter() !== filter
      || (request.campaignId ?? null) !== (this.campaigns.feedbackCampaign()?.id ?? null)) {
      return { items: [], total: 0 };
    }
    this.feedbackPageResult.set(pageResult);
    if (!request.campaignId) {
      this.feedbackStore.applyPageCounters(normalizedUserId, pageResult.counts, pageResult.evaluationCounts);
      this.feedbackPendingCounter = this.feedbackStore.counters().attention;
      this.feedbackRealtimeCounters = this.feedbackStore.counters();
    }
    this.feedbackFilterCountDelta.set({});
    return {
      items: [
        ...FeedbackInfoCardConverter.convertList(pageResult.items, { state: pageResult.state }),
        ...pageResult.evaluations.map(item => FeedbackInfoCardConverter.convertService(item, filter === 'own-events'))
      ],
      total: pageResult.total
    };
  }

  private activeUserId(): string {
    return this.userProfileStore.activeUserProfile()?.id?.trim() || this.userProfileStore.activeUserId().trim();
  }

  private async startFeedback(item: FeedbackContracts.FeedbackDto, event?: Event): Promise<void> {
    event?.stopPropagation();
    if (!this.feedbackPageResult()?.itemMatchesFilter(item, 'pending')) {
      return;
    }
    const selection = this.openSelection(item.eventId, 'feedbackCounts');
    this.clearLoadedFeedbackDetail(selection.eventId);
    this.feedbackDetailLoading.set(true);
    this.feedbackSubmitted.set(false);
    this.feedbackSubmitMessage.set('');
    try {
      const detail = await this.feedbackService.loadDetail(selection);
      if (this.isCurrent(selection) && detail.eventId === selection.eventId) {
        this.applyLoadedFeedbackDetail(detail, item.title);
      }
    } catch {
      if (this.isCurrent(selection)) {
        this.feedbackSubmitMessage.set('Feedback could not be loaded. Please try again.');
      }
    } finally {
      if (this.isCurrent(selection)) this.feedbackDetailLoading.set(false);
    }
  }

  protected readonly feedbackFlowModel = computed(() => FeedbackFormFlowConverter.convert(
    this.feedbackDetailDto(),
    { eventTitle: this.feedbackCurrentEventTitle() }
  ));

  protected async onFeedbackFlowSave(event: FormFlowSaveEvent): Promise<void> {
    const selection = this.selection();
    if (!selection || !this.isCurrent(selection) || this.feedbackSubmitted() || this.feedbackSubmitting()) {
      return;
    }
    const submittedAtIso = new Date().toISOString();
    const feedback = new FeedbackContracts.FeedbackDetailDto(
      this.feedbackDetailDto()
    ).withFormValue(event.value).submitted({ submittedAtIso });
    if (!feedback.eventId || feedback.cards.length === 0) {
      return;
    }
    this.feedbackDetailValue.set(feedback);
    this.feedbackSubmitting.set(true);
    try {
      const persisted = await this.feedbackService.submit(selection.userId, feedback);
      if (!this.isCurrent(selection)) return;
      this.applyActivityFeedbackSubmitSync(persisted);
      this.feedbackSubmitted.set(true);
      this.feedbackSubmitMessage.set(`Feedback submitted successfully for ${this.feedbackCurrentEventTitle()}.`);
      this.clearLoadedFeedbackDetail(persisted.eventId);
    } catch {
      if (this.isCurrent(selection)) this.feedbackSubmitMessage.set('Feedback could not be saved. Please try again.');
    } finally {
      if (this.isCurrent(selection)) this.feedbackSubmitting.set(false);
    }
  }

  private applyLoadedFeedbackDetail(
    detail: FeedbackContracts.FeedbackDetailDto,
    fallbackTitle: string
  ): void {
    const pendingDetail = detail.pending({
      activeUserId: this.activeUserId(),
      fallbackTitle
    });
    if (pendingDetail.cards.length === 0) {
      this.clearLoadedFeedbackDetail(pendingDetail.eventId);
      this.completeEmptyFeedbackDetail(fallbackTitle);
      return;
    }
    this.feedbackDetailDto.set(pendingDetail);
    this.feedbackDetailValue.set(pendingDetail.withEmptyAnswers());
  }

  private clearLoadedFeedbackDetail(eventId = ''): void {
    this.feedbackDetailDto.set(null);
    this.feedbackDetailValue.set(new FeedbackContracts.FeedbackDetailDto({ eventId }));
    this.feedbackSubmitting.set(false);
  }

  private applyActivityFeedbackSubmitSync(dto: FeedbackContracts.FeedbackDetailDto): void {
    const eventId = dto.eventId;
    const pageResult = this.feedbackPageResult();
    const sourceItem = pageResult?.itemById(eventId);
    if (!pageResult || !sourceItem || sourceItem.isOwnEvent) return;
    const nextItem = pageResult.applySubmitToItem(sourceItem, dto);
    this.patchFeedbackItem(pageResult, sourceItem, nextItem);
    if (!this.feedbackSmartList) {
      return;
    }
    if (!pageResult.itemMatchesFilter(nextItem, this.feedbackListFilter())) {
      this.removeVisibleFeedbackItem(eventId);
      return;
    }
    patchVisibleRowById(this.feedbackSmartList, eventId, () =>
      FeedbackInfoCardConverter.convert(nextItem, { state: pageResult.state })
    );
  }

  protected async submitFeedbackNote(): Promise<void> {
    const selection = this.selection();
    if (!selection || !this.isCurrent(selection) || !this.canSubmitFeedbackNote()) return;
    const text = this.feedbackNoteForm().text.trim();
    this.feedbackNoteSaving.set(true);
    this.feedbackNoteSubmitMessage.set('');
    try {
      await this.feedbackService.saveNote({ ...selection, text });
      if (this.isCurrent(selection)) this.applyFeedbackNoteSubmitted(selection.eventId, text);
    } catch {
      if (this.isCurrent(selection)) this.feedbackNoteSubmitMessage.set('The note could not be saved. Please try again.');
    } finally {
      if (this.isCurrent(selection)) this.feedbackNoteSaving.set(false);
    }
  }

  protected async openOrganizerFeedback(eventId: string): Promise<void> {
    if (!eventId.trim()) return;
    this.feedbackListFilter.set('own-events');
    const selection = this.openSelection(eventId, 'organizerFeedback');
    this.organizerFeedbackCarouselIndex.set(0);
    this.organizerFeedbackStatDto.set(null);
    this.organizerFeedbackStatLoading.set(true);
    try {
      const stat = await this.feedbackService.loadStatistics(selection);
      if (this.isCurrent(selection)) this.organizerFeedbackStatDto.set(stat);
    } finally {
      if (this.isCurrent(selection)) this.organizerFeedbackStatLoading.set(false);
    }
  }

  protected selectOrganizerFeedbackCarousel(index: number): void {
    const sections = this.organizerFeedbackCarouselSections();
    if (index < 0 || index >= sections.length) {
      return;
    }
    this.organizerFeedbackCarouselIndex.set(index);
  }

}
