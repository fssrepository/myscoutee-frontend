import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PoliciesInputComponent } from './policies-input.component';

describe('Policies input', () => {
  it('updates optional consent in a locked checkout without making mandatory policies editable', () => {
    const fixture = TestBed.createComponent(PoliciesInputComponent);
    const acceptedPolicyIds = signal<readonly string[]>([]);
    const disabled = signal(false);
    const onToggle = vi.fn();
    fixture.componentRef.setInput('config', { approval: { enabled: true, acceptedPolicyIds, disabled, onToggle } });
    fixture.componentRef.setInput('readOnly', true);
    fixture.componentRef.setInput('enabled', true);
    fixture.componentInstance.writeValue([
      { id: 'terms', title: 'Terms', description: 'Required', required: true },
      { id: 'news', title: 'News', description: 'Optional', required: false }
    ]);
    fixture.detectChanges();
    const inputs = fixture.nativeElement.querySelectorAll('input[type="checkbox"]');
    expect(inputs).toHaveLength(1);
    const checkbox = inputs[0] as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    checkbox.click();
    expect(onToggle).toHaveBeenCalledWith('news');
    acceptedPolicyIds.set(['news']);
    disabled.set(true);
    fixture.detectChanges();
    expect(checkbox.checked).toBe(true);
    expect(checkbox.disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('input[type="checkbox"]')).toBe(checkbox);
    fixture.componentInstance.writeValue([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.event-policies-panel')).toBeNull();
  });
});
