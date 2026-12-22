import { LandingGuideSurfaceDirective } from '@fssrepository/myscoutee-base/app/entry/components/entry-landing/landing-guide-surface.directive';
import { CommonModule, DOCUMENT } from '@angular/common';
import { computed, input, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, inject, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';

import { ProfileExperienceManagerComponent } from '../../../shared/ui/components/core/form/popups/profile-experience-manager';
import {
  FormFlowComponent,
  type FormFlowActionEvent,
  type FormFlowDraft,
  type FormFlowModel,
  PopupComponent,
  type PopupModel,
  I18nPipe
} from '@fssrepository/myscoutee-components';

import { WorkspaceUsersService } from '../../../shared/core/base/services/accounts/workspace-users.service';
import type { ProfileExtDto, UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import type {
  ExperienceEntry,
  ExperienceFilter
} from '../../../shared/core/contracts/accounts/profile.interface';
import {
  ProfileFormFlowDataConverter,
  ProfileFormFlowConverter,
  type ProfileFormFlowMenuContext
} from '../../../shared/ui/converters/profile/profile-form-flow.converter';

type OnboardingExperienceSelectorType = Extract<ExperienceEntry['type'], 'Workspace' | 'School'>;

@Component({
  selector: 'app-profile-onboarding-popup',
  standalone: true,
  imports: [LandingGuideSurfaceDirective,
    CommonModule,
    FormsModule,
    MatIconModule,
    FormFlowComponent,
    PopupComponent,
    ProfileExperienceManagerComponent,
    I18nPipe
  ],
  templateUrl: './profile-onboarding-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './profile-onboarding-popup.component.scss'
})
export class ProfileOnboardingPopupComponent implements OnChanges, OnDestroy {
  private static readonly MIN_REQUIRED_IMAGES = 3;

  @Input() open = false;
  @Input() user: UserDto | null = null;
  @Input() mobile = false;
  readonly title = input('profile.setup');
  readonly message = input('');

  @Output() readonly completed = new EventEmitter<UserDto>();
  @Output() readonly dismissed = new EventEmitter<void>();

  private readonly usersService = inject(WorkspaceUsersService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly document = inject(DOCUMENT);
  private documentScrollLocked = false;
  private previousBodyOverflow = '';
  private previousBodyOverscrollBehavior = '';
  private previousDocumentOverflow = '';
  private previousDocumentOverscrollBehavior = '';

  protected draft: FormFlowDraft<ProfileExtDto> | null = null;
  protected onboardingFlowModel: FormFlowModel | null = null;
  protected saving = false;
  protected saveError = '';
  protected experienceManagerOpen = false;
  protected experienceManagerFilter: ExperienceFilter = 'All';

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['open']) {
      this.syncDocumentScrollLock();
    }
    if (!changes['open'] && !changes['user']) {
      return;
    }
    if (!this.open || !this.user) {
      this.resetPopupState();
      return;
    }
    const nextUserId = this.user.id.trim();
    if (this.draft?.userId === nextUserId) {
      return;
    }
    this.draft = ProfileFormFlowDataConverter.convert(this.user);
    this.saveError = '';
    this.saving = false;
    this.experienceManagerOpen = false;
    this.experienceManagerFilter = 'All';
    this.refreshOnboardingFlowModel();
  }

  ngOnDestroy(): void {
    this.unlockDocumentScroll();
  }

  protected onOnboardingFlowSave(): void {
    if (!this.draft || this.saving) {
      return;
    }
    this.normalizeDraft();
    void this.saveAndComplete();
  }

  protected onOnboardingFlowAction(event: FormFlowActionEvent): void {
    const context = event.context as ProfileFormFlowMenuContext | undefined;
    if (context?.menu === 'experienceSelector') {
      this.openExperienceManager(context.value);
    }
  }

  protected requestDismiss(): void {
    if (this.saving) {
      return;
    }
    this.dismissed.emit();
  }

  protected readonly onboardingPopupModel = computed<PopupModel>(() => {
    return {
      title: this.title(),
      subtitle: this.message() || null,
      ariaLabel: this.title(),
      closeAriaLabel: 'close.profile.setup',
      closeOnBackdrop: false,
      size: 'wide',
      height: 'full',
      headerLayout: 'document',
      headerTone: 'accent',
      headerPalette: 'teal',
      bodyLayout: 'fill',
      onClose: () => this.requestDismiss()
    };
  });

  protected readonly experienceManagerPopupModel: PopupModel = {
    title: 'experience',
    ariaLabel: 'profile.experience.manager.aria',
    closeAriaLabel: 'profile.experience.manager.close.aria',
    size: 'wide',
    height: 'full',
    headerTone: 'accent',
    bodyLayout: 'fill',
    backdropTone: 'dim',
    onClose: () => this.closeExperienceManager()
  };

  protected closeExperienceManager(): void {
    this.experienceManagerOpen = false;
  }

  protected onExperienceManagerEntriesChange(entries: readonly ExperienceEntry[]): void {
    if (!this.draft) {
      return;
    }
    this.draft.data = {
      ...this.draft.data,
      experienceEntries: entries.map(entry => ({ ...entry }))
    };
    this.refreshOnboardingFlowModel();
    this.cdr.markForCheck();
  }

  private async saveAndComplete(): Promise<void> {
    if (!this.user || !this.draft || this.requiredMissingLabels().length > 0 || this.saving) {
      return;
    }
    this.saving = true;
    this.saveError = '';
    let completionEmitted = false;
    try {
      const savedUser = await this.usersService.saveUserProfileExt(this.draft.data);
      if (!savedUser) {
        throw new Error('Profile save returned no user.');
      }
      completionEmitted = true;
      this.completed.emit(savedUser);
    } catch {
      this.saveError = 'Profile could not be saved. Please check the required fields and try again.';
    } finally {
      if (!completionEmitted) {
        this.saving = false;
      }
    }
  }

  private requiredMissingLabels(): string[] {
    if (!this.draft) {
      return [];
    }
    const labels: string[] = [];
    const profile = this.draft.data.profile;
    if (!profile.name.trim()) {
      labels.push('Name');
    }
    if (!profile.birthday.trim()) {
      labels.push('Birthday');
    }
    if (!profile.city.trim()) {
      labels.push('City');
    }
    if ((Number.parseInt(`${profile.height ?? ''}`.replace(/[^0-9]/g, ''), 10) || 0) <= 0) {
      labels.push('Height');
    }
    if (!profile.physique.trim()) {
      labels.push('Physique');
    }
    if (profile.languages.length === 0) {
      labels.push('Language');
    }
    if ((profile.images ?? []).length < ProfileOnboardingPopupComponent.MIN_REQUIRED_IMAGES) {
      labels.push('3 photos');
    }
    return labels;
  }

  private normalizeDraft(): void {
    if (!this.draft) {
      return;
    }
    this.draft = ProfileFormFlowDataConverter.convert(this.draft);
    this.refreshOnboardingFlowModel();
  }

  private resetPopupState(): void {
    this.draft = null;
    this.onboardingFlowModel = null;
    this.saveError = '';
    this.saving = false;
    this.experienceManagerOpen = false;
    this.experienceManagerFilter = 'All';
  }

  private openExperienceManager(type: OnboardingExperienceSelectorType): void {
    if (this.saving) {
      return;
    }
    this.experienceManagerFilter = type;
    this.experienceManagerOpen = true;
  }

  private refreshOnboardingFlowModel(): void {
    this.onboardingFlowModel = this.draft
      ? ProfileFormFlowConverter.convert(this.draft, {
          title: this.title(),
          subtitle: this.message(),
          showHeader: false,
          allowMenuOverflow: true,
          userId: this.user?.id ?? ''
        })
      : null;
  }

  private syncDocumentScrollLock(): void {
    if (this.open) {
      this.lockDocumentScroll();
      return;
    }
    this.unlockDocumentScroll();
  }

  private lockDocumentScroll(): void {
    if (this.documentScrollLocked) {
      return;
    }
    const body = this.document.body;
    const documentElement = this.document.documentElement;
    if (!body || !documentElement) {
      return;
    }
    this.previousBodyOverflow = body.style.overflow;
    this.previousBodyOverscrollBehavior = body.style.overscrollBehavior;
    this.previousDocumentOverflow = documentElement.style.overflow;
    this.previousDocumentOverscrollBehavior = documentElement.style.overscrollBehavior;
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    documentElement.style.overflow = 'hidden';
    documentElement.style.overscrollBehavior = 'none';
    this.documentScrollLocked = true;
  }

  private unlockDocumentScroll(): void {
    if (!this.documentScrollLocked) {
      return;
    }
    const body = this.document.body;
    const documentElement = this.document.documentElement;
    if (body) {
      body.style.overflow = this.previousBodyOverflow;
      body.style.overscrollBehavior = this.previousBodyOverscrollBehavior;
    }
    if (documentElement) {
      documentElement.style.overflow = this.previousDocumentOverflow;
      documentElement.style.overscrollBehavior = this.previousDocumentOverscrollBehavior;
    }
    this.documentScrollLocked = false;
  }
}
