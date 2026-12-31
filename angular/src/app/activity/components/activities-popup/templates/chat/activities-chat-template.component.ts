import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { type CardMenuRequestEvent, SingleRowComponent, type SingleRowData } from '@fssrepository/myscoutee-components';

@Component({
  selector: 'app-activities-chat-template',
  standalone: true,
  imports: [SingleRowComponent],
  templateUrl: './activities-chat-template.component.html',
  styleUrl: './activities-chat-template.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ActivitiesChatTemplateComponent implements OnChanges {
  @Input() row: SingleRowData | null = null;
  @Input() sourceItem: unknown;
  @Input() groupLabel: string | null = null;

  @Output() readonly rowClick = new EventEmitter<Event>();
  @Output() readonly menuRequest = new EventEmitter<CardMenuRequestEvent<SingleRowData>>();

  protected singleRow: SingleRowData | null = null;

  ngOnChanges(): void {
    const row = this.row;
    if (!row) {
      this.singleRow = null;
      return;
    }
    this.singleRow = {
      ...row,
      groupLabel: this.groupLabel
    };
  }
}
