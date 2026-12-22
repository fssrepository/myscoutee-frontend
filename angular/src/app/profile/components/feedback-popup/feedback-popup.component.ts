import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';

import {
  signal,
  Component,
  OnDestroy,
  computed,
  inject,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  FormsModule
} from '@angular/forms';
import {
  APP_STATIC_DATA
} from '../../../shared/core/common/app-static-data';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { USER_FEEDBACK_SUBMIT_CONTEXT_KEY, WorkspaceUsersService } from '../../../shared/core/base/services/accounts/workspace-users.service';
import {
  AppMenuComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type FormFlowModel,
  FormFlowComponent
} from '@fssrepository/myscoutee-components';

import {
  WorkspaceProfileStore
} from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';

interface FeedbackFormValue {
  category: string;
  subject: string;
  details: string;
}

type FeedbackActionId = 'feedback-cancel' | 'feedback-submit';

@Component({
  selector: 'app-profile-feedback-popup',
  standalone: true,
  imports: [FormsModule, AppMenuComponent, FormFlowComponent],
  templateUrl: './feedback-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './feedback-popup.component.scss'
})
export class ProfileFeedbackPopupComponent implements OnDestroy {
  private readonly profileStore = inject(WorkspaceProfileStore);
  private readonly usersService = inject(WorkspaceUsersService);
  private readonly i18n = inject(I18nService);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly submitLoadState = this.runtimeStore.selectLoadingState(USER_FEEDBACK_SUBMIT_CONTEXT_KEY);
  private readonly submissionState = this.runtimeStore.submissionState(this.submitLoadState, 'Unable to send feedback.');
  private submitAbortController: AbortController | null = null;
  private submitRequestVersion = 0;

  protected readonly feedbackCategories = APP_STATIC_DATA.feedbackCategories;
  protected readonly feedbackDetailsMinLength = 8;
  protected readonly isSubmitting = this.submissionState.isSubmitting;
  protected readonly hasSubmitError = this.submissionState.hasSubmitError;
  protected readonly isSubmitSuccess = this.submissionState.isSubmitSuccess;
  protected readonly isSubmitBusy = this.submissionState.isSubmitBusy;
  protected readonly showSubmitRing = this.submissionState.showSubmitRing;
  protected readonly submitErrorMessage = this.submissionState.submitErrorMessage;
  protected readonly feedbackForm = signal(this.createInitialForm());
  protected feedbackSubmitMessage = '';
  protected feedbackSubmitted = false;

  constructor() {
    this.runtimeStore.resetLoadingState(USER_FEEDBACK_SUBMIT_CONTEXT_KEY);
  }

  ngOnDestroy(): void {
    this.abortActiveSubmit();
    this.runtimeStore.resetLoadingState(USER_FEEDBACK_SUBMIT_CONTEXT_KEY);
  }

  protected closePopup(): void {
    this.abortActiveSubmit();
    this.profileStore.closeSettingsPopup();
  }

  protected get feedbackDetailsLength(): number {
    return this.feedbackForm().details.trim().length;
  }

  protected get feedbackDetailsRemaining(): number {
    return Math.max(0, this.feedbackDetailsMinLength - this.feedbackDetailsLength);
  }

  protected canSubmitFeedback(): boolean {
    return !this.isSubmitBusy() && !!this.feedbackForm().subject.trim() && this.feedbackDetailsRemaining === 0;
  }

  private readonly category = computed(() => this.feedbackForm().category);

  protected readonly feedbackFlowModel = computed<FormFlowModel>(() => {
    const disabled = this.isSubmitBusy();
    return {
      title: 'feedback.send.action',
      layout: 'grouped',
      tone: 'blue',
      header: false,
      allowMenuOverflow: true,
      summary: { enabled: false },
      completion: { controls: 'none' },
      save: null,
      steps: [{
        id: 'feedback',
        title: 'feedback',
        chrome: 'none',
        controls: [
          {
            id: 'feedback-category',
            bind: 'category',
            kind: 'menu',
            layout: 'wide',
            label: 'category',
            disabled,
            config: {
              kind: 'select',
              layout: 'list',
              title: 'category',
              trigger: {
                label: APP_STATIC_DATA.feedbackCategoryLabelKeys[this.category()] ?? this.category(),
                icon: 'category',
                palette: this.feedbackCategoryPalette(this.category()),
                layout: 'field',
                disabled,
                ariaLabel: 'feedback.category.select.aria'
              },
              items: this.feedbackCategories.map((category, index) => ({
                id: `feedback-category-${index}`,
                label: APP_STATIC_DATA.feedbackCategoryLabelKeys[category] ?? category,
                icon: this.feedbackCategoryIcon(category),
                kind: 'radio',
                value: category,
                active: category === this.category(),
                checked: category === this.category(),
                palette: this.feedbackCategoryPalette(category),
                surface: 'tinted',
                disabled
              }))
            }
          },
          {
            id: 'feedback-subject',
            bind: 'subject',
            kind: 'text',
            layout: 'wide',
            label: 'subject',
            placeholder: 'short.summary',
            disabled
          },
          {
            id: 'feedback-details',
            bind: 'details',
            kind: 'textarea',
            layout: 'wide',
            label: 'details',
            placeholder: 'profile.feedback.message.placeholder',
            rows: 4,
            required: true,
            minLength: this.feedbackDetailsMinLength,
            disabled
          }
        ]
      }]
    };
  });

  protected readonly feedbackActionMenuItems = computed<readonly AppMenuItem<FeedbackActionId>[]>(() => {
    return [
      {
        id: 'feedback-cancel',
        label: 'cancel',
        layout: 'action',
        palette: 'slate',
        ariaLabel: 'feedback.cancel.action'
      },
      {
        id: 'feedback-submit',
        label: 'send.feedback',
        layout: 'action',
        palette: this.hasSubmitError() ? 'danger' : this.isSubmitSuccess() ? 'success' : 'blue',
        disabled: !this.canSubmitFeedback(),
        ariaLabel: 'send.feedback',
        progress: this.showSubmitRing()
          ? {
              state: this.hasSubmitError() ? 'error' : this.isSubmitSuccess() ? 'success' : 'loading',
              shape: 'button'
            }
          : null
      }
    ];
  });

  protected onFeedbackFlowValueChange(value: unknown): void {
    const record = this.isRecord(value) ? value : {};
    const category = `${record['category'] ?? ''}`;
    this.feedbackForm.set({
      category: this.feedbackCategories.includes(category)
        ? category
        : this.feedbackCategories[0] ?? 'General',
      subject: `${record['subject'] ?? ''}`,
      details: `${record['details'] ?? ''}`
    });
    this.clearSubmitStatus();
  }

  protected onFeedbackActionMenuSelect(event: AppMenuItemSelectEvent<FeedbackActionId>): void {
    if (event.id === 'feedback-cancel') {
      this.closePopup();
    } else if (event.id === 'feedback-submit') {
      void this.submitFeedback();
    }
  }

  protected clearSubmitStatus(): void {
    if (this.isSubmitBusy() || this.feedbackSubmitted) {
      return;
    }
    this.runtimeStore.resetLoadingState(USER_FEEDBACK_SUBMIT_CONTEXT_KEY);
  }

  protected async submitFeedback(): Promise<void> {
    const activeUserId = this.workspace.accountId(this.userProfileStore.activeUserId());
    const subject = this.feedbackForm().subject.trim();
    const details = this.feedbackForm().details.trim();
    if (!activeUserId || !subject || details.length < this.feedbackDetailsMinLength || this.isSubmitting()) {
      return;
    }

    this.runtimeStore.resetLoadingState(USER_FEEDBACK_SUBMIT_CONTEXT_KEY);
    const requestVersion = ++this.submitRequestVersion;
    const abortController = new AbortController();
    this.submitAbortController = abortController;

    const response = await this.usersService.submitUserFeedback(
      {
        userId: activeUserId,
        category: this.feedbackForm().category,
        subject,
        details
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

    const responseMessage = response.message?.trim() ?? '';
    this.feedbackSubmitMessage = responseMessage
      ? this.i18n.translate(responseMessage)
      : this.i18n.translateParams(
        'feedback.submitted.category.success',
        { category: this.feedbackForm().category }
      );
    this.feedbackSubmitted = true;
  }

  private feedbackCategoryIcon(category: string): string {
    switch (category) {
      case 'Bug report':
        return 'bug_report';
      case 'Feature request':
        return 'lightbulb';
      case 'UX improvement':
        return 'touch_app';
      case 'Performance':
        return 'speed';
      default:
        return 'category';
    }
  }

  private feedbackCategoryPalette(category: string): AppMenuPalette {
    switch (category) {
      case 'Bug report':
        return 'danger';
      case 'Feature request':
        return 'amber';
      case 'UX improvement':
        return 'violet';
      case 'Performance':
        return 'green';
      default:
        return 'blue';
    }
  }

  private createInitialForm(): FeedbackFormValue {
    return {
      category: this.feedbackCategories[0] ?? 'General',
      subject: '',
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
    this.runtimeStore.resetLoadingState(USER_FEEDBACK_SUBMIT_CONTEXT_KEY);
  }
}
