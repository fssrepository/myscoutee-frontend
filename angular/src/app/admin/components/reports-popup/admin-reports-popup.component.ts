import { transportCount } from '@fssrepository/myscoutee-base/app/shared/core/common/chat-counters';
import type { Signal } from '@angular/core';
import { reviewStatusControl, type AdminReviewStatusMenuContext } from '../review-status';
import {
  CommonModule
} from '@angular/common';
import {
  Location
} from '@angular/common';
import {
  Component,
  signal,
  computed,
  TemplateRef,
  ViewChild,
  inject,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  from
} from 'rxjs';

import {
  ActivitiesPopupStore,
  eventChatHeaderStateFromChat,
  eventChatPopupRequestFromChat
} from '../../../shared/ui/context/stores/activity/activities-popup.store';
import {
  APP_STATIC_DATA
} from '../../../shared/core/common/app-static-data';
import {
  ActivityUtils
} from '../../../shared/core/base/activity-utils';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { ContentModerationService } from '../../../shared/core/base/services/content/content-moderation.service';
import { CommunityGroupsStore } from '../../../shared/ui/context/stores/community/community-groups.store';
import { CommunityGroupEditorComponent } from '../../../shared/ui/components/community-groups-popup/community-group-editor.component';
import type { CommunityGroup } from '../../../shared/core/contracts/groups/community-group.interface';
import {
  AdminModerationService,
  AdminWorkspaceDataService,
  EventChatsService,
  ShareTokensService,
  type AdminReportedUserDto,
  type AdminReportDto
} from '../../../shared/core';
import {
  AppMenuDispatcher,
  AppMenuOutletComponent,
  ImageCardComponent,
  I18nPipe,
  SingleRowComponent,
  SmartListComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type ImageCardData,
  type ListQuery,
  type PageResult,
  type SingleRowData,
  type SmartListConfig,
  type SmartListItemTemplateContext,
  type SmartListLoadPage,
  type AppMenuPalette,
  PopupComponent,
  type PopupActionEvent,
  type PopupMenuSelectEvent,
  type PopupModel,
  DialogStore
} from '@fssrepository/myscoutee-components';

import type { AdminReviewStatusFilter } from '../../../shared/core/base/services/administration/admin-workspace-data.service';
import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';

import {
  AdminMenuStore
} from '../../../shared/ui/context/stores/admin/admin-menu.store';
import {
  AdminWorkspaceStore
} from '../../../shared/ui/context/stores/admin/admin-workspace.store';
import {
  AdminChatReviewPopupComponent
} from '../chat-review-popup/admin-chat-review-popup.component';
import {
  AdminItemPreviewPopupComponent
} from '../item-preview-popup/admin-item-preview-popup.component';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';

interface AdminReportListItem {
  id: string;
  user: AdminReportedUserDto;
  report: AdminReportDto;
}

interface AdminReportListItemView extends AdminReportListItem {
  display: Signal<SingleRowData>;
}

interface AdminReportListFilters {
  revision?: number;
  status?: AdminReviewStatusFilter;
}

interface AdminBlockedUserListItem {
  card: Signal<ImageCardData<AdminReportedUserDto>>;
  dateIso: string;
  id: string;
  user: AdminReportedUserDto;
}

interface AdminBlockedUserListFilters {
  revision?: number;
}

type AdminReportMenuAction = 'warn' | 'block' | 'unblock' | 'view-chat';
type AdminReportMenuSource = 'report-detail' | 'blocked-user';
type AdminReportActionsMenuItemId =
  | `report-detail:${string}`
  | `blocked-user:${string}`;

interface AdminReportRowMenuContext extends Record<string, unknown> {
  reportItem: AdminReportListItem;
}

interface AdminReportActionsMenuContext {
  action: AdminReportMenuAction;
  source: AdminReportMenuSource;
  user: AdminReportedUserDto;
  reportItem?: AdminReportListItem | null;
}

@Component({
  selector: 'app-admin-reports-popup',
  standalone: true,
  imports: [
    CommunityGroupEditorComponent,
    CommonModule,
    MatIconModule,
    AppMenuOutletComponent,
    ImageCardComponent,
    SingleRowComponent,
    SmartListComponent,
    AdminChatReviewPopupComponent,
    AdminItemPreviewPopupComponent,
    PopupComponent,
    I18nPipe
  ],
  templateUrl: './admin-reports-popup.component.html',
  styleUrl: './admin-reports-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  providers: [AppMenuDispatcher]
})
export class AdminReportsPopupComponent {
  protected readonly admin = inject(AdminMenuStore);
  protected readonly groups = inject(CommunityGroupsStore);
  private readonly contentModeration = inject(ContentModerationService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly workspace = inject(AdminWorkspaceStore);
  private readonly workspaceData = inject(AdminWorkspaceDataService);
  private readonly shareTokensService = inject(ShareTokensService);
  private readonly moderationData = inject(AdminModerationService);
  private readonly chatsService = inject(EventChatsService);
  private readonly activitiesStore = inject(ActivitiesPopupStore);
  private readonly dialogStore = inject(DialogStore);
  private readonly location = inject(Location);
  private readonly i18n = inject(I18nService);
  protected readonly reportDetail = signal<AdminReportListItem | null>(null);
  protected blockedUsersOpen = false;
  protected readonly reportStatusFilter = signal<AdminReviewStatusFilter>('unresolved');
  protected readonly reportsSmartListQuery = computed<Partial<ListQuery<AdminReportListFilters>>>(() => ({
    filters: { status: this.reportStatusFilter() }
  }));
  protected reportMemberShareUrl = '';
  protected reportSourceShareUrl = '';
  private reportShareLinksVersion = 0;

  protected reportItemTemplateRef?: TemplateRef<
    SmartListItemTemplateContext<AdminReportListItemView, AdminReportListFilters>
  >;
  protected blockedUserItemTemplateRef?: TemplateRef<
    SmartListItemTemplateContext<AdminBlockedUserListItem, AdminBlockedUserListFilters>
  >;

  @ViewChild('reportItemTemplate', { read: TemplateRef })
  protected set reportItemTemplate(
    value: TemplateRef<SmartListItemTemplateContext<AdminReportListItemView, AdminReportListFilters>> | undefined
  ) {
    this.reportItemTemplateRef = value;
  }

  @ViewChild('reportsSmartList')
  private reportsSmartList?: SmartListComponent<AdminReportListItemView, AdminReportListFilters>;

  @ViewChild('blockedUsersSmartList')
  private blockedUsersSmartList?: SmartListComponent<AdminBlockedUserListItem, AdminBlockedUserListFilters>;

  @ViewChild('blockedUserItemTemplate', { read: TemplateRef })
  protected set blockedUserItemTemplate(
    value: TemplateRef<SmartListItemTemplateContext<AdminBlockedUserListItem, AdminBlockedUserListFilters>> | undefined
  ) {
    this.blockedUserItemTemplateRef = value;
  }

  protected readonly reportsSmartListConfig: SmartListConfig<AdminReportListItemView, AdminReportListFilters> = {
    pageSize: 10,
    initialPageSize: 20,
    defaultView: 'day',
    emptyLabel: 'admin.reports.empty.title',
    emptyDescription: 'admin.reports.empty.description',
    showStickyHeader: true,
    showFirstGroupMarker: false,
    showGroupMarker: ({ groupIndex }) => groupIndex > 0,
    groupBy: item => item.display().groupLabel ?? '',
    scrollPaddingTop: '2.6rem',
    headerProgress: {
      enabled: true,
      state: () => this.runtimeStore.isDataSourceAvailable() ? 'active' : 'inactive'
    },
    containerClass: {
      'experience-card-list': true,
      'assets-card-list': true,
      'admin-simple-smart-list': true
    },
    trackBy: (_index, item) => item.id
  };

  protected readonly reportsSmartListLoadPage: SmartListLoadPage<AdminReportListItemView, AdminReportListFilters> = (
    query
  ) => from(this.loadReportsPage(query));

  protected readonly blockedUsersSmartListConfig: SmartListConfig<AdminBlockedUserListItem, AdminBlockedUserListFilters> = {
    pageSize: 12,
    initialPageSize: 12,
    defaultView: 'day',
    emptyLabel: 'admin.blocked.users.empty.title',
    emptyDescription: 'admin.blocked.users.empty.description',
    showStickyHeader: true,
    showFirstGroupMarker: false,
    showGroupMarker: ({ groupIndex }) => groupIndex > 0,
    groupBy: item => ActivityUtils.activityGroupLabel(item, 'day', APP_STATIC_DATA.activityGroupLabels),
    listLayout: 'card-grid',
    desktopColumns: 4,
    mobileColumns: 2,
    scrollPaddingTop: '2.6rem',
    headerProgress: {
      enabled: true,
      state: () => this.runtimeStore.isDataSourceAvailable() ? 'active' : 'inactive'
    },
    containerClass: {
      'experience-card-list': true,
      'admin-blocked-smart-list': true
    },
    trackBy: (_index, item) => item.id
  };

  protected readonly blockedUsersSmartListLoadPage: SmartListLoadPage<AdminBlockedUserListItem, AdminBlockedUserListFilters> = (
    query
  ) => from(this.loadBlockedUsersPage(query));

  protected readonly reportsPopupModel = computed<PopupModel<AdminReviewStatusMenuContext>>(() => {
    const selectedUser = this.admin.selectedReportedUser();
    const blockedCount = this.workspace.dashboard()?.blockedUsers.length ?? 0;
    return {
      title: selectedUser ? 'history' : 'reported.users',
      subtitle: selectedUser?.name ?? 'admin.reports.members.description',
      ariaLabel: 'reported.users',
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerActions: [
        {
          id: 'blocked-users',
          icon: 'person_off',
          label: 'blocked.users',
          ariaLabel: 'open.blocked.users',
          palette: 'danger',
          counter: blockedCount > 0
            ? { value: blockedCount, max: 9 }
            : null,
          disabled: blockedCount === 0,
          compactOnMobile: true
        }
      ],
      toolbarControls: [
        reviewStatusControl('reports', this.reportStatusFilter(), this.workspace.reviewCounts())
      ],
      onClose: () => this.admin.closePopup(),
      onAction: event => this.onReportsPopupAction(event),
      onMenuSelect: event => this.onReportsPopupMenuSelect(event)
    };
  });

  protected readonly detailView = computed(() => {
    const item = this.reportDetail();
    if (!item) return null;
    this.i18n.revision();
    return {
      item,
      popup: this.reportDetailPopupModel(item),
      reportReasonToneClass: this.reportReasonToneClass(item.report),
      reporterImageUrl: this.reporterImageUrl(item.report),
      reporterInitial: this.reporterInitial(item.report),
      shortDate: this.shortDate(item.report.createdDate),
      reportBadgeLabel: this.reportBadgeLabel(item.report),
      memberImageUrl: this.memberImageUrl(item.user),
      reportedUserImageCard: this.reportedUserImageCard(item.user, 'report-detail', item),
      showSourceCard: item.report.sourceType !== 'profile',
      reportSourceIcon: this.reportSourceIcon(item.report),
      sourceCardTitle: this.sourceCardTitle(item.report),
      sourceCardMeta: this.sourceCardMeta(item.report),
      reportSourceLabel: this.reportSourceLabel(item.report),
      eventDateLabel: this.eventDateLabel(item.report),
      sourceCardSubtitle: this.sourceCardSubtitle(item.report)
    };
  });

  private reportDetailPopupModel(item: AdminReportListItem): PopupModel {
    return {
      title: 'report.details',
      subtitle: this.reportTitle(item.user, item.report),
      ariaLabel: 'report.details',
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'auto',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      onClose: () => this.closeReportDetails()
    };
  }

  protected readonly blockedUsersPopupModel: PopupModel = {
    title: 'blocked.users',
    subtitle: 'admin.blocked.users.subtitle',
    ariaLabel: 'blocked.users',
    closeAriaLabel: 'close',
    size: 'wide',
    height: 'full',
    headerTone: 'accent',
    bodyLayout: 'fill',
    backdropTone: 'dim',
    onClose: () => this.closeBlockedUsers()
  };

  private onReportsPopupAction(event: PopupActionEvent): void {
    if (event.action.id === 'blocked-users') {
      this.openBlockedUsers(event.sourceEvent);
    }
  }

  private onReportsPopupMenuSelect(event: PopupMenuSelectEvent<AdminReviewStatusMenuContext>): void {
    const status = event.itemSelect.context?.status;
    if (!status) {
      return;
    }
    this.selectReportStatus(status, event.itemSelect.sourceEvent);
  }

  private selectReportStatus(status: AdminReviewStatusFilter, event?: Event): void {
    event?.stopPropagation();
    if (this.reportStatusFilter() === status) {
      return;
    }
    this.reportStatusFilter.set(status);
    this.closeReportDetails();
  }

  protected openReportDetails(item: AdminReportListItem): void {
    this.reportDetail.set(item);
    this.admin.openReportDetail(item.user, item.report);
    void this.prepareReportShareLinks(item);
  }

  protected reportSingleRow(item: AdminReportListItem, groupLabel: string | null): SingleRowData {
    const report = item.report;
    const badge = this.reportBadgeLabel(report);
    const tone = this.reportSingleRowTone(report);
    return {
      id: item.id,
      groupLabel,
      title: report.reporterName || 'Reporter',
      subtitle: `${report.reporterName || 'Reporter'} reported ${this.reportedHandle(item)}`,
      detail: report.details || this.reportMeta(report),
      avatarInitials: this.reporterInitial(report),
      avatarUrl: this.reporterImageUrl(report) || null,
      avatarToneClass: `user-color-${item.user.gender}`,
      avatarAriaLabel: report.reporterName || 'Reporter',
      surfaceTone: tone,
      badges: [
        {
          label: badge,
          title: badge,
          ariaLabel: badge,
          tone,
          position: 'top-right'
        }
      ],
      menuActions: [
        this.isReportResolved(report) ? 'markUnresolved' : 'markSolved'
      ],
      clickable: true,
      eagerDetail: item
    };
  }

  protected onReportRowMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const context = event.context as AdminReportRowMenuContext | undefined;
    const actionId = event.id;
    const item = context?.reportItem ?? null;
    if (!item || (actionId !== 'markSolved' && actionId !== 'markUnresolved')) {
      return;
    }
    event.sourceEvent.preventDefault();
    event.sourceEvent.stopPropagation();
    this.confirmReportResolved(item, actionId === 'markSolved');
  }

  protected closeReportDetails(): void {
    this.reportDetail.set(null);
    this.reportShareLinksVersion += 1;
    this.reportMemberShareUrl = '';
    this.reportSourceShareUrl = '';
  }

  protected openBlockedUsers(event?: Event): void {
    event?.stopPropagation();
    this.blockedUsersOpen = true;
  }

  protected closeBlockedUsers(): void {
    this.blockedUsersOpen = false;
  }

  protected reviewReport(report: AdminReportDto): void {
    if (report.sourceType === 'community' && report.sourceId) {
      void this.contentModeration.detail<CommunityGroup>(this.workspace.currentAdminUserId(), `group:${report.sourceId}`)
        .then(group => this.groups.editor.set({ group, readOnly: true }))
        .catch(() => this.dialogStore.openInfo('moderation.failed', { title: 'groups.report' }));
      return;
    }
    if (report.sourceType === 'chat' || report.chatId) {
      this.admin.openChatReview(report);
      return;
    }
    this.admin.openItemPreview(report);
  }

  protected blockUser(user: AdminReportedUserDto): void {
    this.dialogStore.open({
      title: this.i18n.translateParams('admin.reports.confirm.block.title', { user: user.name }),
      message: 'admin.reports.confirm.block.message',
      confirmLabel: 'admin.reports.action.block',
      busyConfirmLabel: 'admin.reports.action.block.busy',
      confirmTone: 'danger',
      onConfirm: () => this.blockModerationUser(
        user.userId,
        this.i18n.translate('myscoutee.support.blocked.review.message')
      )
    });
  }

  private confirmReportResolved(item: AdminReportListItem, resolved: boolean): void {
    this.dialogStore.open({
      title: resolved
        ? 'admin.reports.confirm.mark.solved.title'
        : 'admin.reports.confirm.mark.unresolved.title',
      message: resolved
        ? this.i18n.translateParams('admin.reports.confirm.mark.solved.message', {
          user: item.report.reporterName || this.i18n.translate('admin.reports.fallback.reporter')
        })
        : 'admin.reports.confirm.mark.unresolved.message',
      confirmLabel: resolved ? 'admin.review.action.mark.solved' : 'admin.review.action.mark.unresolved',
      busyConfirmLabel: resolved ? 'admin.review.action.mark.solved.busy' : 'admin.review.action.mark.unresolved.busy',
      confirmTone: resolved ? 'accent' : 'warning',
      onConfirm: () => this.setReportResolved(item, resolved)
    });
  }

  private async setReportResolved(item: AdminReportListItem, resolved: boolean): Promise<void> {
    const dashboard = await this.workspaceData.setReportResolved(
      item.report.id,
      resolved,
      this.workspace.currentAdminUserId()
    );
    this.workspace.applyDashboard(dashboard);
    this.closeReportDetails();
    this.reportsSmartList?.removeVisibleItemByIdentity(item.id, { totalDelta: -1 });
  }

  protected reportedUserImageCard(
    user: AdminReportedUserDto,
    source: AdminReportMenuSource,
    reportItem?: AdminReportListItem
  ): ImageCardData<AdminReportedUserDto> {
    const current = this.workspace.reportedUser(user.userId) ?? user;
    const blocked = this.isUserBlocked(current);
    const unread = transportCount(current.supportChatUnread) || null;
    const detail = source === 'report-detail';
    const prefix = detail ? 'report-detail-member' : 'blocked-user';
    const title = this.memberCardTitle(user);
    return {
      id: `${prefix}-${user.userId || user.name || 'member'}`,
      title,
      subtitle: this.memberDescription(user, blocked),
      imageUrl: this.memberImageUrl(user) || null,
      aspectRatio: '3 / 4',
      frame: detail ? 'compact' : undefined,
      mediaFit: 'contain',
      placeholderIcon: blocked ? 'person_off' : 'person',
      placeholderLabel: user.initials,
      layout: 'overlay',
      toneClass: [
        'admin-reported-user-image-card',
        blocked ? 'admin-reported-user-image-card--blocked' : 'admin-reported-user-image-card--reported'
      ].join(' '),
      statusChip: {
        icon: blocked ? 'person_off' : 'person',
        title: blocked ? 'Blocked user' : 'admin.report.user.title',
        ariaLabel: blocked ? 'Blocked user' : 'admin.report.user.title',
        palette: blocked ? 'danger' : 'green'
      },
      menu: {
        id: `${prefix}-menu-${user.userId || user.name}`,
        title,
        trigger: {
          icon: 'more_horiz',
          counter: detail ? null : unread,
          ariaLabel: detail ? 'member.moderation.actions' : 'moderation.user.blocked.actions.aria'
        },
        items: this.reportActionItems(user, source, blocked, unread, current.hasSupportChat === true && !!current.supportChatId?.trim(), reportItem)
      },
      eagerDetail: user
    };
  }

  protected onReportActionsMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const context = event.context as AdminReportActionsMenuContext | undefined;
    if (!context) {
      return;
    }
    switch (context.action) {
      case 'warn':
        this.warnReportedUser(context.user, context.reportItem, event.sourceEvent);
        break;
      case 'block':
        event.sourceEvent.preventDefault();
        event.sourceEvent.stopPropagation();
        this.blockUser(context.user);
        break;
      case 'unblock':
        this.unblockUser(context.user, event.sourceEvent);
        break;
      case 'view-chat':
        this.viewBlockedUserChat(context.user, event.sourceEvent);
        break;
    }
  }

  protected warnReportedUser(user: AdminReportedUserDto, reportItem?: AdminReportListItem | null, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.admin.openWarnChat(user, reportItem?.report ?? null);
  }

  protected viewBlockedUserChat(user: AdminReportedUserDto, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    void this.openBlockedUserChat(user);
  }

  protected unblockUser(user: AdminReportedUserDto, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.dialogStore.open({
      title: this.i18n.translateParams('admin.reports.confirm.unblock.title', { user: user.name }),
      message: 'admin.reports.confirm.unblock.message',
      confirmLabel: 'admin.reports.action.unblock',
      busyConfirmLabel: 'admin.reports.action.unblock.busy',
      confirmTone: 'accent',
      confirmPalette: 'success',
      onConfirm: () => this.unblockModerationUser(user.userId)
    });
  }

  private reportActionItems(
    user: AdminReportedUserDto,
    source: AdminReportMenuSource,
    blocked: boolean,
    unread: number | null,
    chatAvailable: boolean,
    reportItem?: AdminReportListItem | null
  ): AppMenuItem<AdminReportActionsMenuItemId, AdminReportActionsMenuContext>[] {
    const blockedList = source === 'blocked-user';
    const warned = this.isReportWarned(reportItem?.report);
    const items: AppMenuItem<AdminReportActionsMenuItemId, AdminReportActionsMenuContext>[] = [];
    const blockAction = blocked
      ? this.reportActionItem(user, source, 'unblock', 'unblock.user', 'lock_open', 'success', undefined, reportItem)
      : this.reportActionItem(user, source, 'block', 'block.user', 'block', 'danger', undefined, reportItem);
    if (blocked || blockedList) {
      items.push(blockAction);
    } else if (!warned) {
      items.push(this.reportActionItem(user, source, 'warn', 'warn', 'chat', 'warning', undefined, reportItem));
    }
    if ((blocked || blockedList || warned) && chatAvailable) {
      items.push(this.reportActionItem(user, source, 'view-chat', 'view.chat', 'forum', 'blue',
        unread, reportItem));
    }
    if (!blocked && !blockedList) items.push(blockAction);
    return items;
  }

  private reportActionItem(
    user: AdminReportedUserDto,
    source: AdminReportMenuSource,
    action: AdminReportMenuAction,
    label: string,
    icon: string,
    palette: AppMenuPalette,
    counter?: number | null,
    reportItem?: AdminReportListItem | null
  ): AppMenuItem<AdminReportActionsMenuItemId, AdminReportActionsMenuContext> {
    const userId = user.userId || 'member';
    const reportId = reportItem?.report.id || userId;
    const scopeId = source === 'report-detail'
      ? `${reportId}:${userId}`
      : userId;
    return {
      id: `${source}:${scopeId}:${action}` as AdminReportActionsMenuItemId,
      label,
      icon,
      palette,
      surface: 'tinted',
      counter,
      context: { action, source, user, reportItem: reportItem ?? null }
    };
  }

  private isUserBlocked(user: AdminReportedUserDto): boolean {
    return user.profileStatus?.trim() === 'blocked';
  }

  protected isReportWarned(report: AdminReportDto | null | undefined): boolean {
    const reportId = `${report?.id ?? ''}`.trim();
    const resolvedReport = reportId ? this.workspace.report(reportId) : null;
    return `${resolvedReport?.warnedAtIso ?? report?.warnedAtIso ?? ''}`.trim().length > 0;
  }

  private reportEntries: { user: AdminReportedUserDto; report: AdminReportDto }[] = [];
  private blockedEntries: AdminReportedUserDto[] = [];

  protected reporterInitial(report: AdminReportDto): string {
    return (report.reporterName || 'R').trim().charAt(0).toUpperCase() || 'R';
  }

  protected reporterImageUrl(report: AdminReportDto): string {
    return `${report.reporterImageUrl ?? ''}`.trim();
  }

  protected reportSourceIcon(report: AdminReportDto): string {
    if (report.sourceType === 'profile') return 'person';
    if (report.sourceType === 'community') return 'groups';
    if (report.sourceType === 'chat' || report.chatId) {
      return 'forum';
    }
    if (report.sourceType === 'asset' || report.assetId) {
      return 'inventory_2';
    }
    return 'event';
  }

  protected reportSourceLabel(report: AdminReportDto): string {
    if (report.sourceType === 'profile') return this.i18n.translate('profile');
    if (report.sourceType === 'community') return report.sourceText || this.i18n.translate('groups.title');
    if (report.sourceType === 'chat' || report.chatId) {
      return report.chatTitle || 'Reported chat';
    }
    if (report.sourceType === 'asset' || report.assetId) {
      return [report.assetType, report.sourceText].filter(Boolean).join(' · ') || this.i18n.translate('reported.asset');
    }
    return report.eventTitle || this.i18n.translate('reported.event');
  }

  protected reportBadgeLabel(report: AdminReportDto): string {
    return this.i18n.translate(`${report.reason ?? ''}`.trim() || 'report.label');
  }

  protected reportReasonToneClass(report: AdminReportDto): string {
    const sourceTone = `${report.sourceType ?? ''}`.trim().toLowerCase();
    if (sourceTone === 'chat') {
      return 'admin-report-tone-chat';
    }
    if (sourceTone === 'asset') {
      return 'admin-report-tone-asset';
    }
    return `admin-report-tone-${`${report.reason ?? ''}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'general'}`;
  }

  protected reportSingleRowTone(report: AdminReportDto): NonNullable<SingleRowData['surfaceTone']> {
    if (report.sourceType === 'chat' || report.chatId) {
      return 'info';
    }
    if (report.sourceType === 'asset' || report.assetId) {
      return 'warning';
    }
    const label = `${report.reason ?? ''}`.toLowerCase();
    if (label.includes('harassment') || label.includes('abuse') || label.includes('safety')) {
      return 'danger';
    }
    return 'accent';
  }

  protected isReportResolved(report: AdminReportDto): boolean {
    return `${report.resolvedAtIso ?? ''}`.trim().length > 0;
  }

  protected reportedHandle(item: AdminReportListItem): string {
    return `${item.report.handle ?? ''}`.trim() || item.user.name;
  }

  protected memberImageUrl(user: AdminReportedUserDto): string {
    return `${user.imageUrl ?? ''}`.trim();
  }

  protected memberDescription(user: AdminReportedUserDto, blocked: boolean): string {
    return [
      user.city,
      blocked ? 'blocked' : user.profileStatus,
      `${user.reportCount} report${user.reportCount === 1 ? '' : 's'}`
    ].filter(Boolean).join(' · ');
  }

  protected blockedDate(user: AdminReportedUserDto): string {
    return `${user.blockedAtIso ?? user.lastReportedAtIso ?? ''}`.trim();
  }

  protected memberCardTitle(user: AdminReportedUserDto): string {
    return [
      `${user.name ?? ''}`.trim() || 'Member',
      this.estimatedMemberAge(user)
    ].filter(Boolean).join(', ');
  }

  protected eventContextLabel(report: AdminReportDto): string {
    const eventTitle = `${report.eventTitle ?? ''}`.trim();
    return eventTitle;
  }

  protected eventDateLabel(report: AdminReportDto): string {
    const date = new Date(`${report.eventStartAtIso ?? ''}`);
    if (Number.isNaN(date.getTime())) {
      return '';
    }
    return date.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }

  protected sourceTypeLabel(report: AdminReportDto): string {
    switch (`${report.sourceType ?? ''}`.trim()) {
      case 'profile':
        return this.i18n.translate('profile');
      case 'community':
        return this.i18n.translate('groups.title');
      case 'chat':
        return this.i18n.translate('chat');
      case 'asset':
        return this.i18n.translate('asset');
      case 'subEvent':
        return 'Sub-event';
      case 'group':
        return this.i18n.translate('group');
      case 'event':
        return this.i18n.translate('event');
      default:
        return report.chatId ? this.i18n.translate('chat') : report.assetId ? this.i18n.translate('asset') : this.i18n.translate('event');
    }
  }

  protected sourceCardTitle(report: AdminReportDto): string {
    if (report.sourceType === 'community') return this.reportSourceLabel(report);
    if (report.sourceType === 'chat' || report.chatId) {
      return report.chatTitle || this.i18n.translate('reported.chat.message');
    }
    if (report.sourceType === 'asset' || report.assetId) {
      return report.assetType ? `${report.assetType} resource` : this.i18n.translate('reported.asset');
    }
    return report.eventTitle || this.i18n.translate('reported.event');
  }

  protected sourceCardSubtitle(report: AdminReportDto): string {
    if (report.sourceType === 'chat' || report.chatId) {
      return report.sourceText || 'Open chat at the reported message.';
    }
    return report.sourceText || this.eventContextLabel(report) || 'Open shared source context.';
  }

  protected sourceCardMeta(report: AdminReportDto): string {
    return [this.sourceTypeLabel(report), this.eventContextLabel(report)].filter(Boolean).join(' · ');
  }

  private reportMemberTargetUrl(item: AdminReportListItem): string {
    const params = new URLSearchParams();
    params.set('supportTarget', 'member');
    params.set('memberUserId', item.user.userId);
    if (item.report.eventId) {
      params.set('ownerId', item.report.eventId);
      params.set('ownerType', 'event');
    }
    return `/game?${params.toString()}`;
  }

  protected openSharedUrl(url: string, event?: Event): void {
    event?.stopPropagation();
    const normalized = `${url ?? ''}`.trim();
    if (!normalized || typeof window === 'undefined') {
      return;
    }
    window.open(normalized, '_blank', 'noopener,noreferrer');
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

  private async blockModerationUser(userId: string, message: string): Promise<void> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return;
    }
    const result = await this.moderationData.blockUser(
      normalizedUserId,
      this.userProfileStore.activeAdminUser(),
      message
    );
    this.workspace.applyModerationActionResult(normalizedUserId, result);
    this.syncBlockedUserVisibleCard(normalizedUserId);
  }

  private async unblockModerationUser(userId: string): Promise<void> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return;
    }
    const result = await this.moderationData.unblockUser(
      normalizedUserId,
      this.userProfileStore.activeAdminUser()
    );
    this.workspace.applyModerationActionResult(normalizedUserId, result);
    this.syncBlockedUserVisibleCard(normalizedUserId);
  }

  private syncBlockedUserVisibleCard(userId: string): void {
    if (!this.blockedUsersOpen) {
      return;
    }
    const normalizedUserId = userId.trim();
    const blockedUser = this.workspace.blockedUser(normalizedUserId);
    if (!blockedUser) {
      this.blockedUsersSmartList?.removeVisibleItemByIdentity(normalizedUserId, { totalDelta: -1 });
      return;
    }
    this.blockedUsersSmartList?.patchVisibleItemByKey(normalizedUserId, () => this.buildBlockedUserListItem(blockedUser));
  }

  private async openBlockedUserChat(user: AdminReportedUserDto): Promise<void> {
    const resolvedUser = this.workspace.reportedUser(user.userId) ?? user;
    const chatId = `${resolvedUser.supportChatId ?? ''}`.trim();
    if (!resolvedUser.hasSupportChat || !chatId) {
      this.dialogStore.openInfo('The support chat is not available yet.', {
        title: 'moderation.user.chat.error.title'
      });
      return;
    }
    let chat: ChatDTO | null;
    try {
      chat = await this.chatsService.queryChatById(chatId);
    } catch {
      this.dialogStore.openInfo('The support chat could not be loaded. Please try again.', {
        title: 'moderation.user.chat.error.title'
      });
      return;
    }
    if (!chat) {
      this.dialogStore.openInfo('The support chat could not be found.', {
        title: 'moderation.user.chat.error.title'
      });
      return;
    }
    this.closeBlockedUsers();
    this.closeReportDetails();
    this.admin.closePopup();
    this.activitiesStore.openEventChat(
      eventChatPopupRequestFromChat(chat),
      eventChatHeaderStateFromChat(chat)
    );
  }

  private async loadReportsPage(query: ListQuery<AdminReportListFilters>): Promise<PageResult<AdminReportListItemView>> {
    const start = Number(query.cursor ?? 0);
    if (!start) {
      const status = query.filters?.status ?? this.reportStatusFilter();
      const selectedUser = this.admin.selectedReportedUser();
      const users = selectedUser ? [selectedUser] : await this.loadReportedUsers(status);
      this.reportEntries = users.flatMap(user => user.reports
        .filter(report => !selectedUser || this.isReportResolved(report) === (status === 'resolved'))
        .map(report => ({ user, report }))
      ).sort((a, b) => Date.parse(b.report.createdDate) - Date.parse(a.report.createdDate));
    }
    const end = start + query.pageSize;
    return {
      items: this.reportEntries.slice(start, end).map(({ user, report }) => this.buildReportListItem(user, report)),
      total: this.reportEntries.length,
      nextCursor: end < this.reportEntries.length ? String(end) : null
    };
  }

  private async loadBlockedUsersPage(query: ListQuery<AdminBlockedUserListFilters>): Promise<PageResult<AdminBlockedUserListItem>> {
    const start = Number(query.cursor ?? 0);
    if (!start) {
      this.blockedEntries = [...await this.loadBlockedUsers()].sort((a, b) =>
        (Date.parse(this.blockedDate(b)) || 0) - (Date.parse(this.blockedDate(a)) || 0)
      );
    }
    const end = start + query.pageSize;
    return {
      items: this.blockedEntries.slice(start, end).map(user => this.buildBlockedUserListItem(user)),
      total: this.blockedEntries.length,
      nextCursor: end < this.blockedEntries.length ? String(end) : null
    };
  }

  private async loadReportedUsers(status: AdminReviewStatusFilter): Promise<AdminReportedUserDto[]> {
    return this.workspace.applyDashboard(
      await this.workspaceData.loadReportedUsersDashboard(this.workspace.currentAdminUserId(), status)
    ).reportedUsers;
  }

  private async loadBlockedUsers(): Promise<AdminReportedUserDto[]> {
    return this.workspace.applyBlockedUsers(
      await this.workspaceData.loadBlockedUsers(this.workspace.currentAdminUserId())
    );
  }

  private buildBlockedUserListItem(user: AdminReportedUserDto) {
    return {
      id: user.userId,
      user,
      card: computed(() => {
        this.i18n.revision();
        return this.reportedUserImageCard(user, 'blocked-user');
      }),
      dateIso: this.blockedDate(user) || user.lastReportedAtIso || new Date().toISOString()
    };
  }

  private buildReportListItem(user: AdminReportedUserDto, report: AdminReportDto) {
    const item = {
      id: `${user.userId}:${report.id}`,
      user,
      report
    };
    return {
      ...item,
      display: computed(() => {
        this.i18n.revision();
        return this.reportSingleRow(item, ActivityUtils.activityGroupLabel({ dateIso: report.createdDate }, 'day', APP_STATIC_DATA.activityGroupLabels));
      })
    };
  }

  private reportTitle(user: AdminReportedUserDto, report: AdminReportDto): string {
    return `${report.reporterName} reported ${user.name}`;
  }

  private estimatedMemberAge(user: AdminReportedUserDto): string {
    const seed = ActivityUtils.hashText(`admin-member-age:${user.userId}:${user.name}`);
    return String(24 + (seed % 12));
  }

  private reportMeta(report: AdminReportDto): string {
    return [
      report.reason,
      this.reportSourceLabel(report),
      this.shortDate(report.createdDate)
    ].filter(Boolean).join(' · ');
  }

  private reportSourceTargetUrl(report: AdminReportDto): string {
    if (report.sourceType === 'chat' || report.chatId) {
      const params = new URLSearchParams();
      params.set('supportTarget', 'chat-message');
      if (report.chatId) {
        params.set('chatId', report.chatId);
      }
      if (report.messageId) {
        params.set('messageId', report.messageId);
      }
      return `/game?${params.toString()}`;
    }
    if (report.sourceType === 'asset' || report.assetId) {
      const params = new URLSearchParams();
      params.set('supportTarget', 'asset');
      const assetType = `${report.assetType ?? ''}`.trim();
      if (assetType) {
        params.set('assetFilter', assetType);
      }
      if (report.assetId || report.sourceId) {
        params.set('assetId', report.assetId || report.sourceId!);
      }
      if (report.sourceText) {
        params.set('assetTitle', report.sourceText);
      }
      if (report.eventTitle) {
        params.set('assetSubtitle', report.eventTitle);
      }
      params.set('assetCategory', this.assetCategoryFromReport(report));
      params.set('assetPreview', this.assetPreviewUrl(report));
      const assetCity = this.assetCityFromEventTitle(report.eventTitle);
      if (assetCity) {
        params.set('assetCity', assetCity);
      }
      if (report.details) {
        params.set('assetDetails', report.details);
      }
      return `/game?${params.toString()}`;
    }
    const params = new URLSearchParams();
    params.set('supportTarget', 'event');
    if (report.eventId || report.sourceId) {
      params.set('eventId', report.eventId || report.sourceId!);
    }
    return `/game?${params.toString()}`;
  }

  private assetCategoryFromReport(report: AdminReportDto): string {
    const text = [
      report.sourceText,
      report.details,
      report.eventTitle
    ].join(' ').toLowerCase();
    if (text.includes('game') || text.includes('box') || text.includes('card')) {
      return 'Games';
    }
    if (text.includes('speaker') || text.includes('audio')) {
      return 'Audio';
    }
    if (text.includes('first aid') || text.includes('safety')) {
      return 'Safety';
    }
    if (text.includes('camp') || text.includes('tent')) {
      return 'Camping';
    }
    return 'Games';
  }

  private assetPreviewUrl(report: AdminReportDto): string {
    const seed = encodeURIComponent([
      `${report.assetType ?? report.sourceType ?? 'asset'}`.toLowerCase(),
      report.assetId || report.sourceId || report.sourceText || report.eventTitle || 'reported-asset'
    ].filter(Boolean).join('-'));
    return `https://picsum.photos/seed/${seed}/1200/700`;
  }

  private async prepareReportShareLinks(item: AdminReportListItem): Promise<void> {
    const version = ++this.reportShareLinksVersion;
    this.reportMemberShareUrl = '';
    this.reportSourceShareUrl = '';
    const ownerUserId = `${item.report.reporterUserId ?? ''}`.trim();
    if (!ownerUserId) {
      return;
    }
    const source = item.report.sourceType === 'community' || item.report.sourceType === 'profile'
      ? '' : this.reportSourceTargetUrl(item.report);
    const [memberToken, sourceToken] = await this.shareTokensService
      .createAdminHelpTokens(ownerUserId, this.reportMemberTargetUrl(item), source)
      .catch(() => ['', '']);
    if (version !== this.reportShareLinksVersion || this.reportDetail()?.id !== item.id) return;
    const link = (token: string) => token ? this.location.prepareExternalUrl(`/admin/help/${encodeURIComponent(token)}`) : '';
    this.reportMemberShareUrl = link(memberToken);
    this.reportSourceShareUrl = link(sourceToken);
  }

  private assetCityFromEventTitle(value: string | null | undefined): string {
    const title = `${value ?? ''}`.trim();
    if (!title) {
      return '';
    }
    const parts = title.split(/[-·]/).map(part => part.trim()).filter(Boolean);
    return parts.length > 1 ? parts[parts.length - 1] : '';
  }
}
