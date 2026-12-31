import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';
import { AssetPolicyListComponent } from './asset-policy-list.component';

it('displays required policies and lets the borrower toggle only optional policies', () => {
  const fixture = TestBed.createComponent(AssetPolicyListComponent);
  fixture.componentRef.setInput('policies', [
    { id: 'terms', title: 'Terms', description: 'Read before pickup' },
    { id: 'extra', title: 'Extra', required: false }
  ]);
  fixture.componentRef.setInput('acceptedPolicyIds', ['extra']);
  const toggle = vi.fn();
  fixture.componentInstance.policyToggled.subscribe(toggle);
  fixture.detectChanges();
  const host: HTMLElement = fixture.nativeElement;
  expect(host.querySelector('.is-required')?.textContent).toContain('Read before pickup');
  expect(host.querySelectorAll('input')).toHaveLength(1);
  const optional = host.querySelector('input')!;
  expect(optional.checked).toBe(true);
  optional.click();
  expect(toggle).toHaveBeenCalledExactlyOnceWith('extra');
});
