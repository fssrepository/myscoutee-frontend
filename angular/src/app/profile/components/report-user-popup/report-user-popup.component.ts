import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import {
  signal,
  Component,
  OnDestroy,
  computed,
  effect,
  inject,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  FormsModule
} from '@angular/forms';
import {
  APP_STATIC_DATA
} from '../../../shared/core/common/app-static-data';
import { USER_REPORT_USER_SUBMIT_CONTEXT_KEY, WorkspaceUsersService } from '../../../shared/core/base/services/accounts/workspace-users.service';
import {
  AppMenuComponent,
  I18nPipe,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type FormFlowControlModel,
  type FormFlowModel,
  FormFlowComponent
} from '@fssrepository/myscoutee-components';

import {
  WorkspaceProfileStore
} from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';

interface ReportUserFormValue {
  handle: string;
  contextSummary: string;
  reason: string;
  details: string;
}

type ReportUserActionId = 'report-user-cancel' | 'report-user-submit';

@Component({
  selector: 'app-profile-report-user-popup',
  standalone: true,
  imports: [FormsModule, AppMenuComponent, FormFlowComponent, I18nPipe],
  templateUrl: './report-user-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './report-user-popup.component.scss'
})
export class ProfileReportUserPopupComponent implements OnDestroy {
  private readonly i18n = inject(I18nService);

  private readonly profileStore = inject(WorkspaceProfileStore);
  private readonly usersService = inject(WorkspaceUsersService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly submitLoadState = this.runtimeStore.selectLoadingState(USER_REPORT_USER_SUBMIT_CONTEXT_KEY);
  private readonly submissionState = this.runtimeStore.submissionState(this.submitLoadState, 'Unable to submit report.');
  private lastContextKey = '';
  private submitAbortController: AbortController | null = null;
  private submitRequestVersion = 0;

  protected readonly reportUserReasons = APP_STATIC_DATA.reportUserReasons;
  protected readonly reportUserHandleMinLength = 3;
  protected readonly reportUserDetailsMinLength = 12;
  protected readonly reportUserContext = this.profileStore.reportUserContext;
  protected readonly isContextualReport = computed(() => {
    const context = this.reportUserContext();
    return !!context?.targetUserId?.trim() && !!context?.eventId?.trim();
  });
  protected readonly isSubmitting = this.submissionState.isSubmitting;
  protected readonly hasSubmitError = this.submissionState.hasSubmitError;
  protected readonly isSubmitSuccess = this.submissionState.isSubmitSuccess;
  protected readonly isSubmitBusy = this.submissionState.isSubmitBusy;
  protected readonly showSubmitRing = this.submissionState.showSubmitRing;
  protected readonly submitErrorMessage = this.submissionState.submitErrorMessage;
  protected readonly reportUserForm = signal(this.createInitialForm());
  protected reportUserSubmitMessage = '';
  protected reportUserSubmitted = false;

  constructor() {
    this.runtimeStore.resetLoadingState(USER_REPORT_USER_SUBMIT_CONTEXT_KEY);
    effect(() => {
      const context = this.reportUserContext();
      const contextKey = [
        context?.targetUserId?.trim() ?? '',
        context?.memberEntryId?.trim() ?? '',
        context?.eventId?.trim() ?? '',
        context?.eventTitle?.trim() ?? '',
        context?.eventStartAtIso?.trim() ?? '',
        context?.eventTimeframe?.trim() ?? '',
        context?.sourceType?.trim() ?? '',
        context?.sourceId?.trim() ?? '',
        context?.chatId?.trim() ?? '',
        context?.messageId?.trim() ?? ''
      ].join('|');
      if (contextKey === this.lastContextKey) {
        return;
      }
      this.lastContextKey = contextKey;
      this.abortActiveSubmit();
      this.reportUserForm.set(this.createInitialForm());
      this.reportUserSubmitMessage = '';
      this.reportUserSubmitted = false;
      this.runtimeStore.resetLoadingState(USER_REPORT_USER_SUBMIT_CONTEXT_KEY);
    });
  }

  ngOnDestroy(): void {
    this.abortActiveSubmit();
    this.runtimeStore.resetLoadingState(USER_REPORT_USER_SUBMIT_CONTEXT_KEY);
  }

  protected closePopup(): void {
    this.abortActiveSubmit();
    this.profileStore.closeSettingsPopup();
  }

  protected get reportUserHandleLength(): number {
    return this.reportUserForm().handle.trim().length;
  }

  protected get reportUserDetailsLength(): number {
    return this.reportUserForm().details.trim().length;
  }

  protected get reportUserHandleValid(): boolean {
    return this.reportUserHandleLength >= this.reportUserHandleMinLength;
  }

  protected get reportUserDetailsValid(): boolean {
    return this.reportUserDetailsLength >= this.reportUserDetailsMinLength;
  }

  protected canSubmitReportUser(): boolean {
    return this.isContextualReport() && !this.isSubmitBusy() && this.reportUserHandleValid && this.reportUserDetailsValid;
  }

  private readonly reason = computed(() => this.reportUserForm().reason);

  protected readonly reportUserFlowModel = computed<FormFlowModel>(() => {
    const disabled = this.isSubmitBusy();
    const controls: FormFlowControlModel[] = [
      {
        id: 'report-user-handle',
        bind: 'handle',
        kind: 'text',
        layout: 'wide',
        label: 'user',
        placeholder: 'selected.member',
        required: true,
        minLength: this.reportUserHandleMinLength,
        readOnly: this.isContextualReport(),
        disabled
      }
    ];
    if (this.isContextualReport()) {
      controls.push({
        id: 'report-user-context',
        bind: 'contextSummary',
        kind: 'textarea',
        layout: 'wide',
        label: 'event.context',
        rows: 3,
        readOnly: true,
        disabled
      });
    }
    controls.push(
      {
        id: 'report-user-reason',
        bind: 'reason',
        kind: 'menu',
        layout: 'wide',
        label: 'reason',
        disabled,
        config: {
          kind: 'select',
          layout: 'list',
          title: 'reason',
          trigger: {
            label: this.reason(),
            icon: this.reportUserReasonIcon(this.reason()),
            palette: this.reportUserReasonPalette(this.reason()),
            layout: 'field',
            disabled,
            ariaLabel: 'report.reason.select.aria'
          },
          items: this.reportUserReasons.map((reason, index) => ({
            id: `report-user-reason-${index}`,
            label: reason,
            icon: this.reportUserReasonIcon(reason),
            kind: 'radio',
            value: reason,
            active: reason === this.reason(),
            checked: reason === this.reason(),
            palette: this.reportUserReasonPalette(reason),
            surface: 'tinted',
            disabled
          }))
        }
      },
      {
        id: 'report-user-details',
        bind: 'details',
        kind: 'textarea',
        layout: 'wide',
        label: 'details',
        placeholder: 'report.details.placeholder',
        rows: 4,
        required: true,
        minLength: this.reportUserDetailsMinLength,
        disabled
      }
    );
    return {
      title: 'report.user',
      layout: 'grouped',
      tone: 'orange',
      header: false,
      allowMenuOverflow: true,
      summary: { enabled: false },
      completion: { controls: 'none' },
      save: null,
      steps: [{
        id: 'report-user',
        title: 'report.user',
        chrome: 'none',
        controls
      }]
    };
  });

  protected readonly reportUserActionMenuItems = computed<readonly AppMenuItem<ReportUserActionId>[]>(() => {
    return [
      {
        id: 'report-user-cancel',
        label: 'cancel',
        layout: 'action',
        palette: 'slate',
        ariaLabel: 'report.cancel.action'
      },
      {
        id: 'report-user-submit',
        label: 'submit.report',
        layout: 'action',
        palette: this.hasSubmitError() ? 'danger' : this.isSubmitSuccess() ? 'success' : 'blue',
        disabled: !this.canSubmitReportUser(),
        ariaLabel: 'submit.report',
        progress: this.showSubmitRing()
          ? {
              state: this.hasSubmitError() ? 'error' : this.isSubmitSuccess() ? 'success' : 'loading',
              shape: 'button'
            }
          : null
      }
    ];
  });

  protected onReportUserFlowValueChange(value: unknown): void {
    const record = this.isRecord(value) ? value : {};
    const reason = `${record['reason'] ?? ''}`;
    this.reportUserForm.set({
      handle: this.isContextualReport()
        ? this.reportUserContext()?.targetName?.trim() || ''
        : `${record['handle'] ?? ''}`,
      contextSummary: this.reportContextSummary(),
      reason: this.reportUserReasons.includes(reason)
        ? reason
        : this.reportUserReasons[0] ?? 'Harassment',
      details: `${record['details'] ?? ''}`
    });
    this.clearSubmitStatus();
  }

  protected onReportUserActionMenuSelect(event: AppMenuItemSelectEvent<ReportUserActionId>): void {
    if (event.id === 'report-user-cancel') {
      this.closePopup();
    } else if (event.id === 'report-user-submit') {
      void this.submitReportUser();
    }
  }

  protected reportContextSummary(): string {
    const context = this.reportUserContext();
    if (!context) {
      return '';
    }
    const contextLabel = this.reportContextLabel(context.ownerType);
    const lines = [
      `User: ${context.targetName.trim() || 'Unknown user'}`,
      `${contextLabel}: ${context.eventTitle?.trim() || `Unknown ${contextLabel.toLowerCase()}`}`
    ];
    const dateLabel = this.reportEventDateLabel();
    if (dateLabel) {
      lines.push(`Date: ${dateLabel}`);
    }
    return lines.join('\n');
  }

  private reportContextLabel(ownerType: string | null | undefined): string {
    switch (ownerType) {
      case 'asset':
        return this.i18n.translate('asset');
      case 'subEvent':
        return 'Sub-event';
      case 'group':
        return this.i18n.translate('group');
      default:
        return this.i18n.translate('event');
    }
  }

  protected reportEventDateLabel(): string {
    const context = this.reportUserContext();
    const startAtIso = `${context?.eventStartAtIso ?? ''}`.trim();
    if (startAtIso) {
      const parsed = new Date(startAtIso);
      if (Number.isFinite(parsed.getTime())) {
        return parsed.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric'
        });
      }
    }
    return `${context?.eventTimeframe ?? ''}`.trim();
  }

  protected clearSubmitStatus(): void {
    if (this.isSubmitBusy() || this.reportUserSubmitted) {
      return;
    }
    this.runtimeStore.resetLoadingState(USER_REPORT_USER_SUBMIT_CONTEXT_KEY);
  }

  protected async submitReportUser(): Promise<void> {
    const context = this.reportUserContext();
    const activeUserId = this.userProfileStore.activeUserId().trim();
    const target = this.reportUserForm().handle.trim();
    const details = this.reportUserForm().details.trim();
    if (!context || !activeUserId || !this.canSubmitReportUser() || this.isSubmitting()) {
      return;
    }

    this.runtimeStore.resetLoadingState(USER_REPORT_USER_SUBMIT_CONTEXT_KEY);
    const requestVersion = ++this.submitRequestVersion;
    const abortController = new AbortController();
    this.submitAbortController = abortController;

    const response = await this.usersService.submitReportUser(
      {
        userId: activeUserId,
        handle: target,
        reason: this.reportUserForm().reason,
        details,
        targetUserId: context.targetUserId.trim(),
        memberEntryId: `${context.memberEntryId ?? ''}`.trim() || null,
        eventId: context.eventId.trim(),
        eventTitle: `${context.eventTitle ?? ''}`.trim() || null,
        eventStartAtIso: `${context.eventStartAtIso ?? ''}`.trim() || null,
        sourceType: `${context.sourceType ?? ''}`.trim() || null,
        sourceId: `${context.sourceId ?? ''}`.trim() || null,
        sourceText: `${context.sourceText ?? ''}`.trim() || null,
        chatId: `${context.chatId ?? ''}`.trim() || null,
        messageId: `${context.messageId ?? ''}`.trim() || null,
        assetId: `${context.assetId ?? ''}`.trim() || null,
        assetType: `${context.assetType ?? ''}`.trim() || null
      },
      undefined,
      abortController.signal
    );

    if (this.submitAbortController === abortController) {
      this.submitAbortController = null;
    }
    if (requestVersion !== this.submitRequestVersion || abortController.signal.aborted || !response.submitted) {
      return;
    }

    this.reportUserSubmitMessage = response.message?.trim()
      ? response.message
      : `Report submitted successfully for ${target}. Our moderation team will review it.`;
    this.reportUserSubmitted = true;
  }

  private reportUserReasonIcon(reason: string): string {
    switch (reason) {
      case 'Harassment':
        return 'report';
      case 'Spam':
        return 'mark_email_unread';
      case 'Impersonation':
        return 'person_search';
      case 'Hate speech':
        return 'gpp_bad';
      case 'Scam / Fraud':
        return 'warning_amber';
      default:
        return 'flag';
    }
  }

  private reportUserReasonPalette(reason: string): AppMenuPalette {
    switch (reason) {
      case 'Harassment':
      case 'Hate speech':
        return 'danger';
      case 'Spam':
        return 'orange';
      case 'Impersonation':
        return 'violet';
      case 'Scam / Fraud':
        return 'amber';
      default:
        return 'blue';
    }
  }

  private createInitialForm(): ReportUserFormValue {
    const context = this.reportUserContext();
    return {
      handle: context?.targetName?.trim() || '',
      contextSummary: this.reportContextSummary(),
      reason: this.reportUserReasons[0] ?? 'Harassment',
      details: ''
    };
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private abortActiveSubmit(): void {
    this.submitRequestVersion += 1;
    if (!this.submitAbortController) {
      return;
    }
    const controller = this.submitAbortController;
    this.submitAbortController = null;
    controller.abort();
    this.runtimeStore.resetLoadingState(USER_REPORT_USER_SUBMIT_CONTEXT_KEY);
  }
}
