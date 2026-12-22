import { ChangeDetectionStrategy, Component, inject, Input, OnChanges } from '@angular/core';
import { PopupComponent, type PopupModel } from '@fssrepository/myscoutee-components';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { ProfileFeedbackPopupComponent } from '../feedback-popup/feedback-popup.component';
import { ProfileReportUserPopupComponent } from '../report-user-popup/report-user-popup.component';

@Component({
  selector: 'app-profile-support-popup',
  standalone: true,
  imports: [PopupComponent, ProfileFeedbackPopupComponent, ProfileReportUserPopupComponent],
  templateUrl: './profile-support-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [':host { display: contents; }']
})
export class ProfileSupportPopupComponent implements OnChanges {
  @Input({ required: true }) popup!: 'feedback' | 'report-user';
  protected model!: PopupModel;
  private readonly profileStore = inject(WorkspaceProfileStore);

  ngOnChanges(): void {
    const feedback = this.popup === 'feedback';
    const title = feedback ? 'feedback.send.action' : 'report.user';
    this.model = {
      title,
      subtitle: feedback
        ? 'Tell us what works well or what should be improved. Product feedback is triaged by category.'
        : 'Share what happened. Reports are reviewed by moderation, and we use them to improve trust and safety.',
      ariaLabel: title,
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'auto',
      headerTone: 'accent',
      bodyLayout: 'overflow',
      onClose: () => this.profileStore.closeSettingsPopup()
    };
  }
}
