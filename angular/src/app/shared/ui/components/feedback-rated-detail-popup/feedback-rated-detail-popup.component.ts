import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { feedbackTraitLabels } from '../../converters/feedback/feedback-page.converter';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import { FeedbackService } from '../../../core/base/services/feedback/feedback.service';
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

import {
  IndicatorComponent,
  PopupComponent,
  type PopupModel
} from '@fssrepository/myscoutee-components';
import { FeedbackDetailDto } from '../../../core/contracts/feedback/feedback.interface';

import { FeedbackDetailConverter } from '../..';
import {
  ActivitiesPopupStore,
  type FeedbackRatedDetailPopupSession
} from '../../context/stores/activity/activities-popup.store';

@Component({
  selector: 'app-feedback-rated-detail-popup',
  standalone: true,
  imports: [
    CommonModule,
    MatIconModule,
    IndicatorComponent,
    PopupComponent, I18nPipe
  ],
  templateUrl: './feedback-rated-detail-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './feedback-rated-detail-popup.component.scss'
})
export class FeedbackRatedDetailPopupComponent {
  private readonly feedbackService = inject(FeedbackService);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private readonly activitiesPopupStore = inject(ActivitiesPopupStore);
  private readonly destroyRef = inject(DestroyRef);
  private unregisterExplanationContext: (() => void) | null = null;
  private loadRevision = 0;

  protected readonly session = this.activitiesPopupStore.feedbackRatedDetailSession;
  protected readonly detail = signal<FeedbackDetailDto | null>(null);
  protected readonly loading = signal(false);
  protected readonly loadError = signal('');
  protected readonly cards = computed(() => {
    const detail = this.detail();
    return detail ? FeedbackDetailConverter.convert(detail).map(card => ({
      ...card,
      primaryLabel: this.optionLabel(card.answerPrimary, card.primaryOptions),
      secondaryLabel: this.optionLabel(card.answerSecondary, card.secondaryOptions),
      traits: card.selectedTraitIds.map(id => feedbackTraitLabels.get(id) ?? id).filter(Boolean)
    })) : [];
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.unregisterExplanationContext?.();
      this.unregisterExplanationContext = null;
    });
    effect(() => {
      const session = this.session();
      const revision = ++this.loadRevision;
      if (session) {
        this.unregisterExplanationContext ??= this.explanationGuide.registerContext('feedback.detail');
      } else {
        this.unregisterExplanationContext?.();
        this.unregisterExplanationContext = null;
      }
      this.detail.set(null);
      this.loadError.set('');
      if (!session) {
        this.loading.set(false);
        return;
      }
      void this.loadPersistedDetail(session, revision);
    });
  }

  protected readonly popupModel = computed<PopupModel | null>(() => {
    const session = this.session();
    if (!session) return null;
    return {
      title: 'feedback.own.title',
      subtitle: session.eventTitle,
      ariaLabel: `My feedback for ${session.eventTitle}`,
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'default',
      backdropTone: 'dim',
      onClose: event => this.close(event)
    };
  });

  protected readonly popupZIndex: number = 12700;

  protected readonly submittedAtLabel = computed<string>(() => {
    const submittedAtIso = this.detail()?.submittedAtIso ?? '';
    if (!submittedAtIso) {
      return '';
    }
    const submittedAt = new Date(submittedAtIso);
    if (Number.isNaN(submittedAt.getTime())) {
      return submittedAtIso;
    }
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(submittedAt);
  });

  protected close(event?: Event): void {
    event?.stopPropagation();
    this.loadRevision += 1;
    this.activitiesPopupStore.closeFeedbackRatedDetail();
  }

  private async loadPersistedDetail(
    session: FeedbackRatedDetailPopupSession,
    revision: number
  ): Promise<void> {
    this.loading.set(true);
    try {
      const detail = await this.feedbackService.loadDetail({
        userId: session.userId,
        eventId: session.eventId
      });
      if (revision !== this.loadRevision || this.session()?.openedAtIso !== session.openedAtIso) {
        return;
      }
      if (detail.eventId !== session.eventId || !detail.submittedAtIso || detail.cards.length === 0) {
        this.loadError.set('The saved feedback could not be loaded.');
        return;
      }
      this.detail.set(detail);
    } catch {
      if (revision === this.loadRevision) {
        this.loadError.set('The saved feedback could not be loaded.');
      }
    } finally {
      if (revision === this.loadRevision) {
        this.loading.set(false);
      }
    }
  }

  private optionLabel(
    value: string,
    options: readonly { value: string; label: string }[]
  ): string {
    const normalizedValue = value.trim();
    if (!normalizedValue) {
      return 'No answer saved';
    }
    return options.find(option => option.value === normalizedValue)?.label ?? normalizedValue;
  }
}
