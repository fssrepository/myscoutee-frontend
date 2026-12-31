import { TestBed } from '@angular/core/testing';
import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../popup-adapter-loaders';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

  it('discards the active editor state only for the owner that registered the bindings', () => {
    const store = TestBed.inject(WorkspaceProfileStore);
    const owner = {};
    store.registerBindings(owner);
    store.openProfileView({ userId: ' ' });
    store.openProfileView({} as never);
    expect(store.profileViewOpen()).toBe(false);
    store.openProfileView({ userId: ' actor ', label: ' Team ' });
    const target = store.profileViewTarget();
    expect(target).toEqual({ userId: 'actor', label: 'Team' });
    store.openProfileView({ userId: 'actor', label: 'Team' });
    expect(store.profileViewTarget()).toBe(target);
    store.openProfileView({ userId: 'actor' });
    expect(store.profileViewTarget()?.label).toBeNull();
    store.setDeletedAccountReactivationPending(true);
    expect(store.deletedAccountReactivationPending()).toBe(true);
    store.openContactsPopup();
    store.openImpressionsPopup(' one ');
    expect(store.impressionsPopupContext()).toEqual({ contextLabel: null, sourceLabel: null });
    store.openImpressionsPopup(' two ', { sourceLabel: ' Event ', contextLabel: ' Member ' });
    expect(store.impressionsPopupContext()).toEqual({ sourceLabel: 'Event', contextLabel: 'Member' });
    store.openProfileEditor();
    store.clearBindings({});
    expect(store.bindings()).toBe(owner);
    expect(store.impressionsPopupUserId()).toBe('two');
    store.clearBindings(owner);
    expect(store.bindings()).toBeNull();
    expect(store.impressionsPopupOpen()).toBe(false);
    expect(store.contactsPopupOpen()).toBe(false);
    expect(store.profileViewOpen()).toBe(false);
    expect(store.profileEditorOpen()).toBe(false);
    store.clearBindings();
  });

  it('requires a target and a valid source before opening reports and carries the original context', () => {
    const store = TestBed.inject(WorkspaceProfileStore);
    const target = { targetUserId: 'other', targetName: 'Member' };
    store.openReportUserPopup({} as never);
    store.openReportUserPopup({ targetUserId: 'test', targetName: '' });
    store.openReportUserPopup(target);
    store.openReportUserPopup({ ...target, sourceType: 'chat' });
    store.openReportUserPopup({ ...target, sourceType: 'chat', chatId: 'c' });
    expect(store.reportUserContext()).toBeNull();
    store.openReportUserPopup({ ...target, sourceType: 'profile' });
    expect(store.reportUserContext()?.sourceType).toBe('profile');
    const context = { ...target, sourceType: 'chat', chatId: 'c', messageId: 'm', assetId: 'a', assetType: 'car',
      eventTitle: 'Event', eventTimeframe: 'day', eventStartAtIso: '2026-01-01', memberEntryId: 'id',
      sourceId: 'one', sourceText: 'text' };
    store.openReportUserPopup(context);
    expect(store.reportUserContext()).toMatchObject(context);
    store.closeSettingsPopup();
  });

  it('shares an editor load, supports retry, and keeps each loaded popup constructor', async () => {
    class Popup {}
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({
      ProfileEditorComponent: Popup, ProfileImpressionsPopupComponent: Popup, ProfileViewPopupComponent: Popup, ContactsPopupComponent: Popup
    });
    TestBed.configureTestingModule({ providers: [{ provide: POPUP_ADAPTERS, useValue: { load } }] });
    const store = TestBed.inject(WorkspaceProfileStore);
    await Promise.all([store.ensureProfileEditorLoaded(), store.ensureProfileEditorLoaded()]);
    expect(load).toHaveBeenCalledExactlyOnceWith(POPUP_ADAPTER.PROFILE_EDITOR);
    expect(store.profileEditorLoadFailed()).toBe(true);
    for (let attempt = 0; attempt < 2; attempt++) {
      await store.ensureProfileEditorLoaded();
      await store.ensureImpressionsPopupLoaded();
      await store.ensureContactsPopupLoaded();
      await store.ensureProfileViewPopupLoaded();
    }
    expect(load).toHaveBeenCalledTimes(5);
    expect(store.profileEditorLoadFailed()).toBe(false);
    expect([store.profileEditorComponent(), store.impressionsPopupComponent(), store.contactsPopupComponent(),
      store.profileViewPopupComponent()]).toEqual([Popup, Popup, Popup, Popup]);
  });
});
