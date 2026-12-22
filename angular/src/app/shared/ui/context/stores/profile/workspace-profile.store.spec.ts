import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { ProfileStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/profile/profile.store';
import { WorkspaceProfileStore } from './workspace-profile.store';

describe('Shared settings and profile reports', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('keeps required privacy open when the workspace receives an ordinary close request', () => {
    const shared = TestBed.inject(ProfileStore);
    const workspace = TestBed.inject(WorkspaceProfileStore);
    expect(shared).toBe(workspace);
    workspace.requirePrivacyConsent(' revision ');
    workspace.openSettingsPopup('privacy');
    shared.closeSettingsPopup({ keepPrivacyOpen: shared.privacyConsentRequired() });
    expect(workspace.settingsPopup()).toBe('privacy');
    expect(shared.privacyConsentRequiredKey()).toBe('revision');
    workspace.closeSettingsPopup({ keepPrivacyOpen: true, force: true });
    expect(shared.settingsPopup()).toBeNull();
    expect(shared.privacyConsentRequired()).toBe(true);
    shared.clearPrivacyConsentRequirement();
    expect(workspace.privacyConsentRequired()).toBe(false);
  });

  it('clears the report subject when closing or switching to a shared document', () => {
    const shared = TestBed.inject(ProfileStore);
    const workspace = TestBed.inject(WorkspaceProfileStore);
    const request = { targetUserId: 'target', targetName: 'Member', eventId: 'event' };
    workspace.openReportUserPopup(request);
    expect(workspace.reportUserContext()).toMatchObject(request);
    shared.closeSettingsPopup();
    expect(workspace.reportUserContext()).toBeNull();
    workspace.openReportUserPopup(request);
    shared.openSettingsPopup('help');
    expect(workspace.reportUserContext()).toBeNull();
    expect(workspace.settingsPopup()).toBe('help');
  });
});
