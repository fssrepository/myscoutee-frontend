import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import type { ControlValueAccessor } from '@angular/forms';
import { I18nPipe } from '@fssrepository/myscoutee-components';

@Component({
  selector: 'app-group-mode-input',
  imports: [I18nPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../../_mode-switch.scss',
  styles: [`
    :host { display: grid; gap: 6px; color: #233e61; font-size: var(--form-flow-label-font-size, 12px); font-weight: 700; }
    :host > span { line-height: 1; }
    .interface-mode { position: relative; min-height: 2.25rem; }
  `],
  template: `
    <span>{{ 'groups.home.mode' | i18n }}</span>
    <label class="interface-mode" [class.is-advanced]="!matching()">
      <input #mode type="range" min="0" max="1" step="1" [value]="matching() ? 0 : 1"
        [disabled]="disabled()" [attr.aria-label]="'groups.home.mode' | i18n"
        [attr.aria-valuetext]="(matching() ? 'groups.home.matching' : 'groups.home.voting') | i18n"
        (change)="select(mode.valueAsNumber === 0)">
      <span>{{ 'groups.home.matching' | i18n }}</span>
      <span>{{ 'groups.home.voting' | i18n }}</span>
    </label>
  `
})
export class GroupModeInputComponent implements ControlValueAccessor {
  protected readonly matching = signal(true);
  protected readonly disabled = signal(false);
  private change!: (matching: boolean) => void;
  private touch!: () => void;

  writeValue(matching: boolean): void { this.matching.set(matching); }
  setDisabledState(disabled: boolean): void { this.disabled.set(disabled); }
  registerOnChange(fn: (matching: boolean) => void): void { this.change = fn; }
  registerOnTouched(fn: () => void): void { this.touch = fn; }

  protected select(matching: boolean): void {
    this.matching.set(matching);
    this.change(matching);
    this.touch();
  }
}
