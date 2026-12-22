import {
  CommonModule
} from '@angular/common';
import {
  signal,
  computed,
  Component,
  inject,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  FormsModule
} from '@angular/forms';

import {
  AdminModerationService as CoreAdminModerationService,
  type AdminChatMessageDto,
  type AdminModerationActionResult,
  type AdminReportedUserDto
} from '../../../shared/core';
import {
  FormFlowComponent,
  type FormFlowModel,
  AppMenuComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  PopupComponent,
  type PopupModel
} from '@fssrepository/myscoutee-components';

import {
  AdminMenuStore
} from '../../../shared/ui/context/stores/admin/admin-menu.store';
import {
  AdminWorkspaceStore
} from '../../../shared/ui/context/stores/admin/admin-workspace.store';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';

@Component({
  selector: 'app-admin-chat-review-popup',
  standalone: true,
  imports: [CommonModule, FormsModule, PopupComponent, FormFlowComponent, AppMenuComponent],
  templateUrl: './admin-chat-review-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './admin-chat-review-popup.component.scss'
})
export class AdminChatReviewPopupComponent {
  protected readonly admin = inject(AdminMenuStore);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly workspace = inject(AdminWorkspaceStore);
  private readonly moderationData = inject(CoreAdminModerationService);
  protected readonly warningFormValue = signal({
    message: inject(I18nService).translate('moderation.warning.default', 'Please update the reported behavior before your account is blocked.')
  });
  protected readonly sendState = signal<'idle' | 'sending' | 'success' | 'error'>('idle');
  protected readonly sending = computed(() => this.sendState() === 'sending');
  protected readonly sendStatus = computed(() => {
    switch (this.sendState()) {
      case 'success': return 'Warning message was sent to the user.';
      case 'error': return 'Warning message could not be sent. Please try again.';
      default: return '';
    }
  });

  protected readonly chatReviewPopupModel = computed<PopupModel>(() => {
    const isWarning = this.admin.activePopup() === 'warn-chat';
    return {
      title: isWarning ? 'warn.user' : 'reported.chat.message',
      subtitle: isWarning
        ? 'moderation.user.block.message.required'
        : (this.admin.selectedReport()?.chatTitle || 'reported.conversation'),
      ariaLabel: isWarning ? 'warn.user' : 'reported.chat.message',
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      onClose: () => this.admin.closePopup()
    };
  });

  protected readonly reportedMessageId = computed(() => this.admin.selectedReport()?.messageId);
  protected readonly warningFlowModel = computed<FormFlowModel>(() => {
    const user = this.admin.selectedReportedUser();
    return {
      title: 'warning.message',
      subtitle: user ? `${user.name} · ${user.reportCount} reports` : 'moderation.user.block.message.required',
      layout: 'grouped',
      tone: 'orange',
      header: false,
      summary: { enabled: false },
      completion: { controls: 'required' },
      save: null,
      steps: [
        {
          id: 'warning',
          title: 'moderation.warning.title',
          icon: 'chat',
          controls: [
            {
              id: 'message',
              bind: 'message',
              kind: 'textarea',
              layout: 'wide',
              label: 'warning.message',
              rows: 5,
              required: true
            }
          ]
        }
      ]
    };
  });

  protected onWarningFlowValueChange(value: unknown): void {
    const record = this.isRecord(value) ? value : {};
    const nextValue = {
      message: `${record['message'] ?? ''}`
    };
    this.warningFormValue.set(nextValue);
  }

  protected readonly warningActionMenuItems = computed<readonly AppMenuItem<'send-warning'>[]>(() => {
    return [{
      id: 'send-warning',
      label: 'send.warning',
      icon: this.sending() ? 'hourglass_empty' : 'send',
      layout: 'action',
      palette: 'warning',
      disabled: this.sending() || !this.warningFormValue().message.trim() || !this.admin.selectedReportedUser(),
      ariaLabel: 'send.warning',
      progress: this.sending() || this.sendState() === 'error'
        ? {
            state: this.sending() ? 'loading' : 'error',
            shape: 'button'
          }
        : null
    }];
  });

  protected onWarningActionMenuSelect(event: AppMenuItemSelectEvent<'send-warning'>): void {
    if (event.id !== 'send-warning') {
      return;
    }
    void this.sendWarning();
  }

  protected async sendWarning(): Promise<void> {
    const user = this.admin.selectedReportedUser();
    const reportId = this.admin.selectedReport()?.id ?? null;
    const message = this.warningFormValue().message.trim();
    if (!user || !message || this.sending()) {
      return;
    }
    this.sendState.set('sending');
    try {
      await this.warnUser(user.userId, message, reportId);
      this.sendState.set('success');
      this.warningFormValue.set({ message: '' });
    } catch {
      this.sendState.set('error');
    }
  }

  private async warnUser(userId: string, message: string, reportId?: string | null): Promise<void> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return;
    }
    const result = await this.moderationData.warnUser(
      normalizedUserId,
      this.userProfileStore.activeAdminUser(),
      message,
      reportId
    );
    this.applyModerationActionResult(normalizedUserId, result);
  }

  private applyModerationActionResult(
    userId: string,
    result: AdminModerationActionResult | null | undefined
  ): void {
    if (!result) {
      return;
    }
    if (result.dashboard) {
      this.workspace.applyDashboard(result.dashboard);
    }
    if (result.userPatch) {
      this.workspace.patchModerationUser(result.userPatch);
    }
    this.refreshSelectedReportedUser(userId);
  }

  private refreshSelectedReportedUser(userId: string): void {
    const selected = this.admin.selectedReportedUser();
    if (!selected || selected.userId !== userId) {
      return;
    }
    const resolvedUser = this.resolveDashboardReportedUser(userId) ?? selected;
    const selectedReportId = `${this.admin.selectedReport()?.id ?? ''}`.trim();
    const resolvedReport = selectedReportId
      ? resolvedUser.reports.find(report => report.id === selectedReportId) ?? null
      : null;
    if (resolvedReport) {
      this.admin.openReportDetail(resolvedUser, resolvedReport);
      return;
    }
    this.admin.setSelectedReportedUser(resolvedUser);
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private resolveDashboardReportedUser(userId: string): AdminReportedUserDto | null {
    const dashboard = this.workspace.dashboard();
    if (!dashboard) {
      return null;
    }
    const normalizedUserId = userId.trim();
    return [
      ...(dashboard.reportedUsers ?? []),
      ...(dashboard.blockedUsers ?? [])
    ].find(user => user.userId === normalizedUserId) ?? null;
  }
}
