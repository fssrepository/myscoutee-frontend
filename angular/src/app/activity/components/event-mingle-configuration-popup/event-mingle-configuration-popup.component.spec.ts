import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { EventMingleConfigurationPopupComponent } from './event-mingle-configuration-popup.component';
import { I18nService } from '../../../shared/core';

const config = {
  groupSize: 4,
  plannedRounds: 3,
  roundDurationMinutes: 10,
  breakDurationMinutes: 2,
  requireGenderBalance: false
};
function setup(inputs: Record<string, unknown> = {}) {
  const unregister = vi.fn(),
    registerContext = vi.fn(() => unregister);
  TestBed.configureTestingModule({
    providers: [{ provide: ExplanationGuideService, useValue: { registerContext } }]
  });
  const revalidate = vi.spyOn(TestBed.inject(I18nService), 'revalidate');
  const fixture = TestBed.createComponent(EventMingleConfigurationPopupComponent);
  const component = fixture.componentInstance;
  const set = (values: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(values)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };
  const save = vi.fn(),
    cancel = vi.fn();
  component.save.subscribe(save);
  component.cancelled.subscribe(cancel);
  const model = () => component['popupModel']() as any;
  const submit = (menu?: string) =>
    model().onMenuSelect({ itemSelect: { context: menu ? { menu } : undefined } });
  const disabled = () => model().headerControls[0].items[0].disabled();
  const input = (key: string): HTMLInputElement =>
    fixture.nativeElement.querySelector('[data-guide-field="mingle-' + key + '"] input');
  const change = (key: string, v: number | boolean) => {
    const field = input(key);
    if (typeof v === 'boolean') field.checked = v;
    else field.value = String(v);
    field.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    return field;
  };
  set({ open: true, ...inputs });
  return {
    fixture,
    component,
    save,
    cancel,
    submit,
    model,
    disabled,
    input,
    change,
    set,
    registerContext,
    unregister,
    revalidate
  };
}
afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
});
describe('Mingle configuration', () => {
  it('starts with an empty draft, requires all mandatory numbers and emits one normalized configuration', () => {
    const { change, disabled, save, submit, input } = setup();
    expect(input('groupSize').min).toBe('0');
    expect(disabled()).toBe(true);
    submit('save');
    expect(save).not.toHaveBeenCalled();
    expect(change('groupSize', NaN).value).toBe('0');
    change('groupSize', 4.9);
    expect(disabled()).toBe(true);
    change('plannedRounds', 103);
    expect(disabled()).toBe(true);
    change('roundDurationMinutes', 260);
    change('breakDurationMinutes', -3);
    change('require-gender-balance', false);
    expect(disabled()).toBe(false);
    submit();
    expect(save).not.toHaveBeenCalled();
    submit('save');
    expect(save).toHaveBeenCalledExactlyOnceWith({
      ...config,
      plannedRounds: 100,
      roundDurationMinutes: 240,
      breakDurationMinutes: 0
    });
  });
  it('updates the live round minimum without resetting other changes and restores the original on reopen', () => {
    const {
      change,
      set,
      input,
      model,
      cancel,
      save,
      submit,
      registerContext,
      unregister,
      revalidate,
      fixture
    } = setup({ configuration: config, minimumPlannedRounds: 0 });
    expect(registerContext).toHaveBeenCalledWith('event.mingle.configuration');
    expect(input('groupSize').min).toBe('2');
    change('groupSize', 5);
    set({ minimumPlannedRounds: 7.8 });
    expect(input('plannedRounds').value).toBe('7');
    set({ minimumPlannedRounds: 2 });
    expect(input('plannedRounds').value).toBe('7');
    submit('save');
    expect(save).toHaveBeenCalledWith({ ...config, plannedRounds: 7, groupSize: 5 });
    const event = new Event('click');
    model().onClose(event);
    expect(cancel).toHaveBeenCalledWith(event);
    set({ open: false });
    expect(unregister).toHaveBeenCalledOnce();
    set({ open: true, minimumPlannedRounds: 105 });
    expect(input('groupSize').value).toBe('4');
    expect(input('plannedRounds').value).toBe('100');
    expect(revalidate).toHaveBeenCalledTimes(2);
    fixture.destroy();
    expect(unregister).toHaveBeenCalledTimes(2);
  });
  it('only enables additional rounds for a locked event and rejects stale save actions', () => {
    const { input, change, save, submit, set, model } = setup({
      configuration: config,
      readOnly: true,
      minimumPlannedRounds: 3
    });
    expect(model().headerControls).toEqual([]);
    expect(input('plannedRounds').disabled).toBe(true);
    change('groupSize', 20);
    change('require-gender-balance', true);
    submit('save');
    expect(save).not.toHaveBeenCalled();
    set({ allowRoundIncrease: true });
    expect(input('plannedRounds').disabled).toBe(false);
    expect(input('groupSize').disabled).toBe(true);
    change('plannedRounds', 1);
    change('plannedRounds', 4);
    submit('save');
    expect(save).toHaveBeenCalledExactlyOnceWith({ ...config, plannedRounds: 4 });
    set({ open: false });
    submit('save');
    expect(save).toHaveBeenCalledOnce();
  });
  it('shows the saved value even when an out-of-range input clamps back to the same number', () => {
    const { change } = setup({ configuration: { ...config, groupSize: 20 } });
    expect(change('groupSize', 21).value).toBe('20');
  });
});
