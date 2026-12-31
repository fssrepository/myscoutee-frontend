import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import type { ControlValueAccessor } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { I18nPipe } from '@fssrepository/myscoutee-components';

@Component({
  selector: 'app-group-members-input',
  imports: [I18nPipe, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './group-members-input.component.scss',
  template: `
    <section class="followed">
      <label class="followed__switch">
        <mat-icon aria-hidden="true">{{ hidden() ? 'visibility_off' : 'visibility' }}</mat-icon>
        {{ (hidden() ? 'groups.hide.members' : 'groups.show.members') | i18n }}
        <input #visible type="checkbox" role="switch" [checked]="!hidden()" [disabled]="disabled()"
          (change)="select(!visible.checked)">
      </label>
    </section>
  `
})
export class GroupMembersInputComponent implements ControlValueAccessor {
  protected readonly hidden = signal(false);
  protected readonly disabled = signal(false);
  private change!: (hidden: boolean) => void;
  private touch!: () => void;

  writeValue(hidden: boolean): void { this.hidden.set(hidden); }
  setDisabledState(disabled: boolean): void { this.disabled.set(disabled); }
  registerOnChange(fn: (hidden: boolean) => void): void { this.change = fn; }
  registerOnTouched(fn: () => void): void { this.touch = fn; }

  protected select(hidden: boolean): void {
    this.hidden.set(hidden);
    this.change(hidden);
    this.touch();
  }
}
