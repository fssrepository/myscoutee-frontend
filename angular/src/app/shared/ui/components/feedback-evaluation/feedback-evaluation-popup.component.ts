import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { Component, OnDestroy, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  PopupComponent,
  type PopupModel,
  FormFlowComponent,
  type FormFlowModel
} from '@fssrepository/myscoutee-components';

import { FeedbackStore } from '../../context/stores/feedback/feedback.store';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { evaluationFlow } from './evaluation-flow';

/** Evaluation answers opened from the common Feedback list. */
@Component({
  selector: 'app-feedback-evaluation-popup', standalone: true,
  imports: [FormsModule, PopupComponent, FormFlowComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<app-popup [model]="model()" [zIndex]="12600">
    <app-form-flow [model]="flow()" [ngModel]="form()" (ngModelChange)="form.set($event)"
      [saving]="busy()" (save)="submit()"></app-form-flow>
  </app-popup>`
})
export class FeedbackEvaluationPopupComponent implements OnDestroy {
  protected readonly store = inject(FeedbackStore);
  private readonly i18n = inject(I18nService);
  private readonly unregisterGuide = inject(ExplanationGuideService).registerContext('feedback.evaluation');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly form = signal({ criteria: { ...this.store.selected()?.feedback.criteria } });
  protected readonly model = computed<PopupModel>(() => ({
    title: 'feedback.list.title', subtitle: this.store.selected()?.providerName,
    size: 'wide', height: 'full', errorMessage: this.error(), onClose: () => this.store.close()
  }));
  protected readonly flow = computed<FormFlowModel>(() => {
    const item = this.store.selected();
    const t = (key: string) => this.i18n.translate(key);
    if (!item) return { title: t('feedback.list.title'), steps: [] };
    const readOnly = this.store.readOnly();
    return evaluationFlow({...item, id:item.feedback.id, caseTitle:item.feedback.caseTitle}, readOnly, t);
  });
  ngOnDestroy(): void { this.unregisterGuide(); }
  protected async submit(): Promise<void> {
    const item = this.store.selected();
    if (!item || this.store.readOnly() || this.busy()) return;
    this.busy.set(true); this.error.set('');
    try {
      await this.store.action(item, { action: 'submit', ...this.form(), comment: '' });
      if (item === this.store.selected()) this.store.close();
    } catch {
      if (item === this.store.selected()) this.error.set('feedback.evaluation.failed');
    } finally {
      this.busy.set(false);
    }
  }
}
