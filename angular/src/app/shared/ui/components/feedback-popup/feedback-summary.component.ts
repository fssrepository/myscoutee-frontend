import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgClass } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import type { FeedbackOrganizerCarouselSectionData } from '../../converters/feedback/feedback-page.converter';

@Component({
  selector: 'app-feedback-summary',
  imports: [NgClass, MatIconModule, I18nPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './feedback-summary.component.html',
  styleUrl: './feedback-summary.component.scss'
})
export class FeedbackSummaryComponent {
  readonly data = input.required<FeedbackOrganizerCarouselSectionData>({alias:'section'});
  readonly service = input(false);
}
