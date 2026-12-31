import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HelpCenterService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/help-center.service';
import { describe, expect, it, vi } from 'vitest';
import { TermsPolicyService } from './terms-policy.service';

describe('Terms policy dialog', () => {
  it('uses the shared revision, releases loading on failure and reuses the landing state', async () => {
    const activeTermsRevision = signal<{ id: string } | null>(null);
    const preload = vi.fn().mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(async () => {
      activeTermsRevision.set({ id: 'published' });
    });
    const applyState = vi.fn((_kind, state) => activeTermsRevision.set(state.activeRevision));
    TestBed.configureTestingModule({ providers: [
      { provide: HelpCenterService, useValue: { activeTermsRevision, preload, applyState } }
    ] });
    const policy = TestBed.inject(TermsPolicyService);
    const failed = policy.prepareOpen();
    expect(policy.loading()).toBe(true);
    await expect(failed).rejects.toThrow('offline');
    expect(policy.loading()).toBe(false);
    expect(await policy.prepareOpen()).toEqual({ id: 'published' });
    const state = { activeRevision: { id: 'landing' } } as Parameters<typeof policy.applyState>[0];
    policy.applyState(state);
    expect(applyState).toHaveBeenCalledWith('terms', state);
    expect(await policy.prepareOpen()).toBe(state.activeRevision);
    expect(preload.mock.calls).toEqual([['terms'], ['terms']]);
    expect(policy.loading()).toBe(false);
  });
});
