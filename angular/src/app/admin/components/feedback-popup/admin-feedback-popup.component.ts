import type { Signal } from '@angular/core';
import { reviewStatusControl, type AdminReviewStatusMenuContext } from '../review-status';
import { CommonModule } from '@angular/common';
import { computed, signal, Component, TemplateRef, ViewChild, inject, ChangeDetectionStrategy } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { from } from 'rxjs';

import { APP_STATIC_DATA } from '../../../shared/core/common/app-static-data';
import { ActivityUtils } from '../../../shared/core/base/activity-utils';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { AdminWorkspaceDataService, type AdminDashboardDto, type AdminFeedbackDto } from '../../../shared/core';
import {
  SingleRowComponent,
  SmartListComponent,
  I18nPipe,
  type AppMenuItemSelectEvent,
  type ListQuery,
  type PageResult,
  type SingleRowData,
  type SmartListConfig,
  type SmartListItemTemplateContext,
  type SmartListLoadPage,
  PopupComponent,
  type PopupMenuSelectEvent,
  type PopupModel,
  DialogStore
} from '@fssrepository/myscoutee-components';
import { WorkspaceChatRowConverter } from '../../../shared/ui';

import type { AdminReviewStatusFilter } from '../../../shared/core/base/services/administration/admin-workspace-data.service';
import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type { UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { AdminWorkspaceStore } from '../../../shared/ui/context/stores/admin/admin-workspace.store';

interface AdminFeedbackListFilters {
  revision?: number;
  status?: AdminReviewStatusFilter;
}

interface AdminFeedbackListItem {
  id: string;
  feedback: AdminFeedbackDto;
  row: SingleRowData;
}


interface AdminFeedbackListItemView extends AdminFeedbackListItem {
  display: Signal<SingleRowData>;
}

interface AdminFeedbackRowMenuContext extends Record<string, unknown> {
  feedbackItem: AdminFeedbackListItem;
}

@Component({
  selector: 'app-admin-feedback-popup',
  standalone: true,
  imports: [CommonModule, MatIconModule, SmartListComponent, SingleRowComponent, PopupComponent, I18nPipe],
  templateUrl: './admin-feedback-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './admin-feedback-popup.component.scss'
})
export class AdminFeedbackPopupComponent {
  protected readonly admin = inject(AdminMenuStore);
  private readonly workspace = inject(AdminWorkspaceStore);
  private readonly workspaceData = inject(AdminWorkspaceDataService);
  private readonly dialogStore = inject(DialogStore);
  private readonly i18n = inject(I18nService);
  private readonly feedbackCategories = new Set(APP_STATIC_DATA.feedbackCategories);
  protected readonly feedbackDetail = signal<AdminFeedbackDto | null>(null);
  protected readonly feedbackStatusFilter = signal<AdminReviewStatusFilter>('unresolved');
  protected readonly feedbackSmartListQuery = computed<Partial<ListQuery<AdminFeedbackListFilters>>>(() => ({
    filters: { status: this.feedbackStatusFilter() }
  }));

  protected feedbackItemTemplateRef?: TemplateRef<
    SmartListItemTemplateContext<AdminFeedbackListItemView, AdminFeedbackListFilters>
  >;

  @ViewChild('feedbackItemTemplate', { read: TemplateRef })
  protected set feedbackItemTemplate(
    value: TemplateRef<SmartListItemTemplateContext<AdminFeedbackListItemView, AdminFeedbackListFilters>> | undefined
  ) {
    this.feedbackItemTemplateRef = value;
  }

  @ViewChild('feedbackSmartList')
  private feedbackSmartList?: SmartListComponent<AdminFeedbackListItemView, AdminFeedbackListFilters>;

  protected readonly feedbackSmartListConfig: SmartListConfig<AdminFeedbackListItemView, AdminFeedbackListFilters> = {
    pageSize: 10,
    initialPageSize: 20,
    defaultView: 'day',
    emptyLabel: 'admin.feedback.empty.title',
    emptyDescription: 'admin.feedback.empty.description',
    showStickyHeader: true,
    showFirstGroupMarker: false,
    showGroupMarker: ({ groupIndex }) => groupIndex > 0,
    groupBy: item => item.display().groupLabel ?? '',
    scrollPaddingTop: '2.6rem',
    headerProgress: {
      enabled: true
    },
    containerClass: {
      'experience-card-list': true,
      'assets-card-list': true,
      'admin-simple-smart-list': true
    },
    trackBy: (_index, item) => item.id
  };

  protected readonly feedbackSmartListLoadPage: SmartListLoadPage<AdminFeedbackListItemView, AdminFeedbackListFilters> = (
    query
  ) => from(this.loadFeedbackPage(query));

  protected readonly feedbackPopupModel = computed<PopupModel<AdminReviewStatusMenuContext>>(() => {
    return {
      title: 'application.feedback',
      subtitle: 'feedback.submitted.from.the.app',
      ariaLabel: 'application.feedback',
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      toolbarControls: [
        reviewStatusControl('feedback', this.feedbackStatusFilter(), this.workspace.reviewCounts())
      ],
      onClose: () => this.admin.closePopup(),
      onMenuSelect: event => this.onFeedbackPopupMenuSelect(event)
    };
  });

  protected readonly detailView = computed(() => {
    const item = this.feedbackDetail();
    if (!item) return null;
    this.i18n.revision();
    return {
      item,
      popup: this.feedbackDetailPopupModel(item),
      feedbackCategoryToneClass: this.feedbackCategoryToneClass(item),
      feedbackAvatarUrl: this.feedbackAvatarUrl(item),
      feedbackInitial: this.feedbackInitial(item),
      shortDate: this.shortDate(item.createdDate),
      feedbackCategoryLabel: this.feedbackCategoryLabel(item)
    };
  });

  private feedbackDetailPopupModel(item: AdminFeedbackDto): PopupModel {
    return {
      title: 'feedback.details',
      subtitle: `${item.userName} · ${this.feedbackListMeta(item)}`,
      ariaLabel: 'feedback.details',
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'auto',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      onClose: () => this.closeFeedbackDetails()
    };
  }

  private onFeedbackPopupMenuSelect(event: PopupMenuSelectEvent<AdminReviewStatusMenuContext>): void {
    const status = event.itemSelect.context?.status;
    if (!status) {
      return;
    }
    this.selectFeedbackStatus(status, event.itemSelect.sourceEvent);
  }

  private selectFeedbackStatus(status: AdminReviewStatusFilter, event?: Event): void {
    event?.stopPropagation();
    if (this.feedbackStatusFilter() === status) {
      return;
    }
    this.feedbackStatusFilter.set(status);
    this.closeFeedbackDetails();
  }

  protected selectFeedback(item: AdminFeedbackListItem): void {
    this.feedbackDetail.set(item.feedback);
  }

  protected feedbackSingleRow(item: AdminFeedbackListItem, groupLabel: string | null): SingleRowData {
    const feedback = item.feedback;
    const badge = this.feedbackCategoryLabel(feedback);
    return {
      id: item.id,
      groupLabel,
      title: feedback.userName || 'Feedback',
      subtitle: feedback.subject || badge,
      detail: feedback.details || this.feedbackListMeta(feedback),
      avatarInitials: this.feedbackInitial(feedback),
      avatarUrl: this.feedbackAvatarUrl(feedback) || null,
      avatarAriaLabel: feedback.userName || 'Feedback author',
      surfaceTone: this.feedbackSingleRowTone(feedback),
      badges: [
        {
          label: badge,
          title: badge,
          ariaLabel: badge,
          tone: this.feedbackCategoryBadgeTone(feedback),
          position: 'top-right'
        }
      ],
      menuActions: [
        this.isFeedbackResolved(feedback) ? 'markUnresolved' : 'markSolved'
      ],
      clickable: true,
      eagerDetail: feedback
    };
  }

  protected onFeedbackRowMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const context = event.context as AdminFeedbackRowMenuContext | undefined;
    const actionId = event.id;
    const item = context?.feedbackItem ?? null;
    if (!item || (actionId !== 'markSolved' && actionId !== 'markUnresolved')) {
      return;
    }
    event.sourceEvent.preventDefault();
    event.sourceEvent.stopPropagation();
    this.confirmFeedbackResolved(item, actionId === 'markSolved');
  }

  protected closeFeedbackDetails(): void {
    this.feedbackDetail.set(null);
  }

  private confirmFeedbackResolved(item: AdminFeedbackListItem, resolved: boolean): void {
    this.dialogStore.open({
      title: resolved
        ? 'admin.feedback.confirm.mark.solved.title'
        : 'admin.feedback.confirm.mark.unresolved.title',
      message: resolved
        ? this.i18nText('admin.feedback.confirm.mark.solved.message', {
          user: item.feedback.userName || this.i18nText('admin.feedback.fallback.user')
        })
        : 'admin.feedback.confirm.mark.unresolved.message',
      confirmLabel: resolved ? 'admin.review.action.mark.solved' : 'admin.review.action.mark.unresolved',
      busyConfirmLabel: resolved ? 'admin.review.action.mark.solved.busy' : 'admin.review.action.mark.unresolved.busy',
      confirmTone: resolved ? 'accent' : 'warning',
      onConfirm: () => this.setFeedbackResolved(item, resolved)
    });
  }

  private i18nText(key: string, values: Record<string, string> = {}): string {
    let text = this.i18n.translate(key);
    Object.entries(values).forEach(([name, value]) => {
      text = text.split(`{${name}}`).join(value);
    });
    return text;
  }

  private async setFeedbackResolved(item: AdminFeedbackListItem, resolved: boolean): Promise<void> {
    const dashboard = await this.workspaceData.setFeedbackResolved(
      item.feedback.id,
      resolved,
      this.workspace.currentAdminUserId()
    );
    this.applyFeedbackDashboard(dashboard);
    this.closeFeedbackDetails();
    this.feedbackSmartList?.removeVisibleItemByIdentity(item.id, { totalDelta: -1 });
  }

  protected isSelectedFeedback(item: AdminFeedbackDto): boolean {
    return this.feedbackDetail()?.id === item.id;
  }

  protected feedbackListMeta(item: AdminFeedbackDto): string {
    return [item.category, this.shortDate(item.createdDate)].filter(Boolean).join(' · ');
  }

  protected feedbackInitial(item: AdminFeedbackDto): string {
    return (item.userName || 'F').trim().charAt(0).toUpperCase() || 'F';
  }

  protected feedbackAvatarUrl(item: AdminFeedbackDto): string {
    return `${item.userImageUrl ?? ''}`.trim();
  }

  protected feedbackCategoryLabel(item: AdminFeedbackDto): string {
    const category = `${item.category ?? ''}`.trim();
    if (this.feedbackCategories.has(category)) {
      return APP_STATIC_DATA.feedbackCategoryLabelKeys[category] ?? category;
    }
    if (category === 'Safety') {
      return 'ux.improvement';
    }
    if (category === 'Events') {
      return 'feature.request';
    }
    return 'general';
  }

  protected feedbackCategoryToneClass(item: AdminFeedbackDto): string {
    return `admin-feedback-tone-${this.feedbackCategoryLabel(item)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'general'}`;
  }

  protected feedbackSingleRowTone(item: AdminFeedbackDto): NonNullable<SingleRowData['surfaceTone']> {
    switch (this.feedbackCategoryLabel(item)) {
      case 'bug.report':
        return 'danger';
      case 'feature.request':
        return 'success';
      case 'ux.improvement':
        return 'accent';
      case 'performance':
        return 'warning';
      default:
        return 'info';
    }
  }

  protected feedbackCategoryBadgeTone(item: AdminFeedbackDto): NonNullable<SingleRowData['sideLabelTone']> {
    return this.feedbackSingleRowTone(item);
  }

  protected isFeedbackResolved(item: AdminFeedbackDto): boolean {
    return `${item.resolvedAtIso ?? ''}`.trim().length > 0;
  }

  protected feedbackReviewStatus(item: AdminFeedbackDto): AdminReviewStatusFilter {
    return this.isFeedbackResolved(item) ? 'resolved' : 'unresolved';
  }

  protected shortDate(value: string | null | undefined): string {
    const date = new Date(`${value ?? ''}`);
    if (Number.isNaN(date.getTime())) {
      return value ?? '';
    }
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  }

  protected feedbackTime(value: string | null | undefined): string {
    const date = new Date(`${value ?? ''}`);
    if (Number.isNaN(date.getTime())) {
      return `${value ?? ''}`.trim();
    }
    return date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit'
    });
  }

  private feedbackEntries: AdminFeedbackDto[] = [];

  private async loadFeedbackPage(query: ListQuery<AdminFeedbackListFilters>): Promise<PageResult<AdminFeedbackListItemView>> {
    const start = Number(query.cursor ?? 0);
    if (!start) {
      const feedback = await this.loadFeedback(query.filters?.status ?? this.feedbackStatusFilter());
      this.feedbackEntries = [...feedback].sort((a, b) => Date.parse(b.createdDate) - Date.parse(a.createdDate));
    }
    const end = start + query.pageSize;
    return {
      items: this.feedbackEntries.slice(start, end).map(feedback => {
        const item = { id: feedback.id, feedback, row: this.buildFeedbackActivityRow(feedback) };
        return {
          ...item,
          display: computed(() => {
            this.i18n.revision();
            return this.feedbackSingleRow(item, ActivityUtils.activityGroupLabel(item.row, 'day', APP_STATIC_DATA.activityGroupLabels));
          })
        };
      }),
      total: this.feedbackEntries.length,
      nextCursor: end < this.feedbackEntries.length ? String(end) : null
    };
  }

  private async loadFeedback(status: AdminReviewStatusFilter): Promise<AdminFeedbackDto[]> {
    return this.applyFeedbackDashboard(
      await this.workspaceData.loadFeedbackDashboard(this.workspace.currentAdminUserId(), status)
    ).feedback;
  }

  private applyFeedbackDashboard(dashboard: AdminDashboardDto): AdminDashboardDto {
    return this.workspace.applyDashboard(dashboard);
  }

  private buildFeedbackActivityRow(feedback: AdminFeedbackDto): SingleRowData {
    const source: ChatDTO = {
      id: feedback.id,
      avatar: this.feedbackInitial(feedback),
      title: feedback.userName,
      lastMessage: feedback.details,
      lastSenderId: feedback.userId,
      memberIds: [feedback.userId, 'admin'].filter(Boolean),
      unread: 0,
      dateIso: feedback.createdDate,
      channelType: 'serviceEvent',
      serviceContext: 'notification'
    };
    const activeUser = this.chatUser('admin', 'Admin', 'AD', 'woman');
    const usersById = new Map([
      [activeUser.id, activeUser],
      [feedback.userId, this.chatUser(feedback.userId, feedback.userName, this.feedbackInitial(feedback), 'woman')]
    ]);
    return WorkspaceChatRowConverter.convert(source, {
      activeUser,
      resolveUserById: userId => usersById.get(userId) ?? null
    });
  }

  private chatUser(
    id: string,
    name: string,
    initials: string,
    gender: string
  ): UserDto { return ActivityUtils.chatUser(id, name, initials, gender); }
}
