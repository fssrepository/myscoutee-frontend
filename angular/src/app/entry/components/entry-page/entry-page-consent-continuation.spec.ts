import { PrivacyPolicyService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/privacy-policy.service';
import { EntryPageComponent } from './entry-page.component';
import { environment } from '../../../../environments/environment';
import { reportBackendReadiness } from '@fssrepository/myscoutee-base/app/shared/core/common/backend-connectivity';
import { APP_STORAGE_KEYS } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';

describe('EntryPageComponent Explore consent continuation', () => {
  const originalMode = environment.activitiesDataSource;
  const clearConsent = () => {
    localStorage.removeItem(APP_STORAGE_KEYS.entryConsent);
    localStorage.removeItem(APP_STORAGE_KEYS.entryConsentAudit);
    localStorage.removeItem(APP_STORAGE_KEYS.optionalPrivacyApprovals);
  };
  function entry() {
    const revision = { id: 'privacy', version: 1, sections: [{ id: 'required' }] };
    return Object.assign(Object.create(EntryPageComponent.prototype), {
      landingGuide: { enabled: () => true, closePopup: vi.fn() },
      appSetupStore: { privacyMissing: { set: vi.fn() }, explainMissingSetup: vi.fn(() => false), guideRequested: { set: vi.fn() } },
      entryNetworkUnavailable: false,
      entryPrivacyLoading: false,
      entryPrivacySaving: false,
      entryConsentViewOnly: false,
      showEntryConsentPopup: false,
      entryApprovedPrivacySectionIds: new Set<string>(),
      autoOnboardingRequested: false,
      privacyPolicy: { state: () => ({}), activeRevision: () => revision },
      saveEntryPrivacyApprovalState: vi.fn(),
      openDemoUserSelectorPopup: vi.fn(),
      uiText: (text: string) => text
    });
  }
  beforeEach(() => {
    clearConsent();
    environment.activitiesDataSource = 'local';
    reportBackendReadiness(true);
  });
  afterEach(() => {
    clearConsent();
    environment.activitiesDataSource = originalMode;
  });

  it.each(['local', 'http'] as const)('continues one Explore click after saved consent in %s mode', async mode => {
    environment.activitiesDataSource = mode;
    const component = entry();
    await component.openEntryDemo();
    expect(component.entryConsentPrompt).toBe(component.privacyPolicy.activeRevision());
    expect(component.showEntryConsentPopup).toBe(false);
    expect(component.openDemoUserSelectorPopup).not.toHaveBeenCalled();
    await component.acceptEntryConsent([]);
    expect(component.hasEntryConsent).toBe(true);
    expect(component.appSetupStore.privacyMissing.set).toHaveBeenLastCalledWith(false);
    expect(component.showEntryConsentPopup).toBe(false);
    expect(component.openDemoUserSelectorPopup).toHaveBeenCalledOnce();
    await component.acceptEntryConsent([]);
    expect(component.openDemoUserSelectorPopup).toHaveBeenCalledOnce();
  });

  it.each(['closeEntryConsentPopup', 'rejectEntryConsent'])('cancels the pending Explore action on %s', async action => {
    const component = entry();
    await component.openEntryDemo();
    component[action]();
    await component.acceptEntryConsent([]);
    expect(component.openDemoUserSelectorPopup).not.toHaveBeenCalled();
  });

  it('does not continue until privacy choices can be saved, then resumes once on retry', async () => {
    const component = entry();
    await component.openEntryDemo();
    component.saveEntryPrivacyApprovalState.mockImplementationOnce(() => { throw new Error('storage failure'); });
    await component.acceptEntryConsent([]);
    expect(component.hasEntryConsent).toBe(false);
    expect(component.openDemoUserSelectorPopup).not.toHaveBeenCalled();
    expect(component.entryConsentPrompt).toBe(component.privacyPolicy.activeRevision());
    expect(component.showEntryConsentPopup).toBe(false);
    await component.acceptEntryConsent([]);
    expect(component.openDemoUserSelectorPopup).toHaveBeenCalledOnce();
  });

  it('does not open Explore when consent was opened independently, and reuses saved consent on click', async () => {
    const component = entry();
    await component.acceptEntryConsent([]);
    expect(component.openDemoUserSelectorPopup).not.toHaveBeenCalled();
    await component.openEntryDemo();
    expect(component.openDemoUserSelectorPopup).toHaveBeenCalledOnce();
    expect(component.showEntryConsentPopup).toBe(false);
  });

  it.each(['local', 'http'] as const)('uses saved consent for offline Explore only with local adapters (%s)', async mode => {
    environment.activitiesDataSource = mode;
    const component = entry();
    component.entryNetworkUnavailable = true;
    localStorage.setItem(APP_STORAGE_KEYS.entryConsent, JSON.stringify({
      version: 'privacy:privacy:v1', accepted: true, acceptedAtIso: '2026-10-22T02:00:00Z'
    }));
    await component.openEntryDemo();
    expect(component.openDemoUserSelectorPopup).toHaveBeenCalledTimes(mode === 'local' ? 1 : 0);
    expect(component.showEntryConsentPopup).toBe(false);
  });

  it('retains consent approval before opening the offline local demo', async () => {
    const component = entry();
    component.entryNetworkUnavailable = true;
    await component.openEntryDemo();
    expect(component.entryConsentPrompt).toBe(component.privacyPolicy.activeRevision());
    expect(component.showEntryConsentPopup).toBe(false);
    expect(component.openDemoUserSelectorPopup).not.toHaveBeenCalled();
    await component.acceptEntryConsent([]);
    expect(component.hasEntryConsent).toBe(true);
    expect(component.openDemoUserSelectorPopup).toHaveBeenCalledOnce();
  });

  it('rechecks HTTP availability before resuming the original action', async () => {
    environment.activitiesDataSource = 'http';
    const component = entry();
    await component.openEntryDemo();
    component.entryNetworkUnavailable = true;
    await component.acceptEntryConsent([]);
    expect(component.openDemoUserSelectorPopup).not.toHaveBeenCalled();
  });

  it('saves the optional selection only once on first approval from the privacy link', async () => {
    const component = entry();
    component.syncEntryPrivacyApprovalsForRevision = vi.fn();
    component.openEntryConsentPopup(true);
    await component.saveEntryPrivacyChoices(['stats']);
    expect(component.saveEntryPrivacyApprovalState).toHaveBeenCalledExactlyOnceWith(['stats']);
    expect(component.showEntryConsentPopup).toBe(false);
    expect(component.hasEntryConsent).toBe(true);
    expect(component.openDemoUserSelectorPopup).not.toHaveBeenCalled();
  });

  it.each([APP_STORAGE_KEYS.entryConsent, APP_STORAGE_KEYS.entryConsentAudit])(
    'keeps Explore pending when writing %s fails and allows one retry', async key => {
      const component = entry();
      await component.openEntryDemo();
      const write = Storage.prototype.setItem;
      const failure = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, name, value) {
        if (name === key) throw new DOMException('Storage full', 'QuotaExceededError');
        write.call(this, name, value);
      });
      try {
        await component.acceptEntryConsent();
        expect(component.entryPrivacySaving).toBe(false);
        expect(component.hasEntryConsent).toBe(false);
        expect(component.entryPrivacySaveError).toBe('privacy.preferences.save.error');
        expect(component.entryConsentPrompt).toBe(component.privacyPolicy.activeRevision());
        expect(component.showEntryConsentPopup).toBe(false);
        expect(component.openDemoUserSelectorPopup).not.toHaveBeenCalled();
      } finally { failure.mockRestore(); }
      await component.acceptEntryConsent();
      expect(component.openDemoUserSelectorPopup).toHaveBeenCalledOnce();
      expect(component.entryPrivacySaveError).toBe('');
      expect(component.showEntryConsentPopup).toBe(false);
    }
  );

  it('allows retrying a failed revocation without reporting success', async () => {
    const component = entry();
    await component.acceptEntryConsent();
    component.showEntryConsentPopup = true;
    const failure = vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
      throw new DOMException('Unavailable', 'SecurityError');
    });
    try {
      component.rejectEntryConsent();
      expect(component.showEntryConsentPopup).toBe(true);
      expect(component.entryPrivacySaveError).toBe('privacy.preferences.save.error');
      expect(component.hasEntryConsent).toBe(true);
    } finally { failure.mockRestore(); }
    component.rejectEntryConsent();
    expect(component.hasEntryConsent).toBe(false);
    expect(component.showEntryConsentPopup).toBe(false);
    expect(component.entryPrivacySaveError).toBe('');
  });

  it('treats inaccessible or malformed local consent as missing', () => {
    const component = entry();
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Unavailable', 'SecurityError');
    });
    try {
      expect(component.hasEntryConsent).toBe(false);
      expect(component.loadEntryConsentAudit()).toEqual([]);
    } finally { read.mockRestore(); }
    for (const data of ['broken', '{}', 'null', '{"version":"privacy:privacy:v1","accepted":false}',
      '{"version":"privacy:privacy:v1","accepted":true,"acceptedAtIso":"   "}']) {
      localStorage.setItem(APP_STORAGE_KEYS.entryConsent, data);
      localStorage.setItem(APP_STORAGE_KEYS.entryConsentAudit, data);
      expect(component.hasEntryConsent).toBe(false);
      expect(component.loadEntryConsentAudit()).toEqual([]);
    }
  });

  it('preserves a previous revision after failed acceptance but never reinstates revoked consent', async () => {
    const component = entry();
    const previous = JSON.stringify({ version: 'privacy:privacy:v0', accepted: true, acceptedAtIso: '2026-01-01' });
    localStorage.setItem(APP_STORAGE_KEYS.entryConsent, previous);
    const write = Storage.prototype.setItem;
    const failure = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === APP_STORAGE_KEYS.entryConsentAudit) throw new DOMException('Full', 'QuotaExceededError');
      write.call(this, key, value);
    });
    try {
      await component.acceptEntryConsent([]);
      expect(localStorage.getItem(APP_STORAGE_KEYS.entryConsent)).toBe(previous);
      expect(component.hasEntryConsent).toBe(false);
      localStorage.setItem(APP_STORAGE_KEYS.entryConsent, previous.replace(':v0', ':v1'));
      expect(component.hasEntryConsent).toBe(true);
      component.rejectEntryConsent();
      expect(component.entryPrivacySaveError).toBe('privacy.preferences.save.error');
      expect(component.hasEntryConsent).toBe(false);
      expect(component.appSetupStore.privacyMissing.set).toHaveBeenLastCalledWith(true);
    } finally { failure.mockRestore(); }
  });

  it('retries optional preference edits without a second acceptance or audit entry', async () => {
    const component = entry();
    await component.acceptEntryConsent([]);
    const audit = localStorage.getItem(APP_STORAGE_KEYS.entryConsentAudit);
    component.showEntryConsentPopup = true;
    component.entryConsentViewOnly = true;
    component.saveEntryPrivacyApprovalState.mockClear().mockImplementationOnce(() => { throw Error('full'); });
    await component.saveEntryPrivacyChoices(['stats']);
    expect(component.entryPrivacySaveError).toBe('privacy.preferences.save.error');
    expect(component.showEntryConsentPopup).toBe(true);
    expect(component.entryPrivacySaving).toBe(false);
    await component.saveEntryPrivacyChoices(['stats']);
    expect(component.showEntryConsentPopup).toBe(false);
    expect(component.saveEntryPrivacyApprovalState).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(APP_STORAGE_KEYS.entryConsentAudit)).toEqual(audit);
  });

  function documentEntry() {
    const component = entry();
    delete component.saveEntryPrivacyApprovalState;
    const revision = {
      id: 'privacy', version: 1, summary: 'Privacy',
      sections: [{ id: 'required' }, { id: 'stats', optional: true }, { id: 'ads', optional: true }]
    };
    component.privacyPolicy = Object.assign(Object.create(PrivacyPolicyService.prototype), {
      state: () => ({}), activeRevision: vi.fn(() => revision), activeVersionLabel: () => 'v1'
    });
    return { component, revision };
  }

  it('accepts every optional section directly and leaves the document viewer closed', () => {
    const { component, revision } = documentEntry();
    component.onEntryConsentStateChanged(false);
    expect(component.entryConsentPrompt).toBe(revision);
    component.acceptAllEntryConsent(revision);
    expect(component.privacyPolicy.loadEntryOptionalApprovals(revision)).toEqual(new Set(['stats', 'ads']));
    expect(component.hasEntryConsent).toBe(true);
    expect(component.entryConsentPrompt).toBeNull();
    expect(component.showEntryConsentPopup).toBe(false);
  });

  it('remembers rejection for this revision without granting access or retaining optional approvals', () => {
    const { component, revision } = documentEntry();
    component.saveEntryPrivacyApprovalState(['ads']);
    component.rejectEntryConsent(true);
    expect(component.hasEntryConsent).toBe(false);
    expect(component.privacyPolicy.loadEntryOptionalApprovals(revision).size).toBe(0);
    const next = documentEntry().component;
    next.onEntryConsentStateChanged(false);
    expect(next.entryConsentPrompt).toBeNull();
    expect(next.appSetupStore.privacyMissing.set).toHaveBeenCalledWith(true);
    next.privacyPolicy.activeRevision.mockReturnValue({ ...revision, version: 2 });
    next.onEntryConsentStateChanged(false);
    expect(next.entryConsentPrompt.version).toBe(2);
    expect(next.entryPrivacyUpdated).toBe(true);
  });

  it('reopens only the small prompt when Explore follows a rejection and continues after detailed approval', async () => {
    const { component, revision } = documentEntry();
    component.rejectEntryConsent(true);
    expect(component.entryConsentPrompt).toBeNull();
    await component.openEntryDemo();
    expect(component.entryConsentPrompt).toBe(revision);
    expect(component.showEntryConsentPopup).toBe(false);
    expect(component.appSetupStore.explainMissingSetup).not.toHaveBeenCalled();
    component.openEntryConsentPopup(true);
    await component.saveEntryPrivacyChoices(['stats']);
    expect(component.entryConsentPrompt).toBeNull();
    expect(component.showEntryConsentPopup).toBe(false);
    expect(component.openDemoUserSelectorPopup).toHaveBeenCalledOnce();
  });

  it('keeps the compact prompt actionable after a malformed rejection or failed write', () => {
    const { component, revision } = documentEntry();
    localStorage.setItem(APP_STORAGE_KEYS.entryConsentAudit, '[{"action":"rejected"}]');
    component.onEntryConsentStateChanged(false);
    vi.spyOn(component.privacyPolicy, 'saveEntryOptionalApprovals').mockImplementationOnce(() => { throw new Error('full'); });
    component.rejectEntryConsent(true);
    expect(component.entryPrivacySaveError).toBe('privacy.preferences.save.error');
    expect(component.entryConsentPrompt).toBe(revision);
    component.rejectEntryConsent(true);
    expect(component.entryConsentPrompt).toBeNull();
    expect(component.entryPrivacySaveError).toBe('');
  });

  it('does not offer bulk approval when automatic prompts are disabled or the document is empty', () => {
    const { component, revision } = documentEntry();
    const flag = document.createElement('script');
    flag.id = 'myscoutee-consent-auto';
    flag.textContent = '0';
    document.head.appendChild(flag);
    try {
      component.onEntryConsentStateChanged(false);
      expect(component.entryConsentPrompt).toBeNull();
      component.openEntryConsentPopup(true);
      expect(component.showEntryConsentPopup).toBe(true);
    } finally { flag.remove(); }
    component.privacyPolicy.activeRevision.mockReturnValue({ ...revision, sections: [] });
    component.onEntryConsentStateChanged(false);
    expect(component.entryConsentPrompt).toBeNull();
  });

  it('saves only optional sections and keeps the choices when the same revision returns after a gap', () => {
    const { component, revision } = documentEntry();
    component.onEntryConsentStateChanged(false);
    expect(component.entryConsentPrompt).toBe(revision);
    component.openEntryConsentPopup(true);
    const config = component.entryPrivacyDocumentConfig();
    expect(config.closeOnBackdrop).toBe(true);
    expect(config.actions).toMatchObject([{ id: 'entry-privacy-save', visible: true, label: 'privacy.preferences.approve' }]);
    component.onEntryPrivacyDocumentAction({
      id: 'entry-privacy-save', selectedSectionIds: ['stats', 'required', 'missing', 'ads', 'stats']
    });
    expect(component.hasEntryConsent).toBe(true);
    expect(component.entryConsentPrompt).toBeNull();
    expect(component.entryPrivacyDocumentConfig().actions).toEqual([]);
    expect(component.privacyPolicy.loadEntryOptionalApprovals(revision)).toEqual(new Set(['ads', 'stats']));
    component.privacyPolicy.activeRevision.mockReturnValue(null);
    component.openEntryConsentPopup(true);
    expect(component.entryPrivacyDocumentConfig()).toMatchObject({ selectedSectionIds: [], actions: [{ visible: false }] });
    component.privacyPolicy.activeRevision.mockReturnValue(revision);
    component.syncEntryPrivacyApprovalsForRevision();
    const restored = component.entryPrivacyDocumentConfig();
    expect(restored.selectedSectionIds).toEqual(['ads', 'stats']);
    expect(restored.actions).toMatchObject([{ visible: 'dirty', label: 'privacy.preferences.save' }]);
    component.privacyPolicy.activeRevision.mockReturnValue({ ...revision, sections: [{ id: 'required' }] });
    component.syncEntryPrivacyApprovalsForRevision();
    expect(component.entryPrivacyDocumentConfig()).toMatchObject({ selectedSectionIds: [], actions: [{ visible: false }] });
    component.privacyPolicy.activeRevision.mockReturnValue({ ...revision });
    component.syncEntryPrivacyApprovalsForRevision();
    expect(component.entryPrivacyDocumentConfig().selectedSectionIds).toEqual(['ads', 'stats']);
    restored.onClose();
    expect(component.showEntryConsentPopup).toBe(false);
  });

  it('keeps acceptance and cancellation separate from an already approved revision', () => {
    const { component, revision } = documentEntry();
    component.openEntryConsentPopup();
    const act = (id: string) => component.onEntryPrivacyDocumentAction({ id, selectedSectionIds: ['stats'] });
    expect(component.entryPrivacyDocumentConfig().actions).toMatchObject([{ label: 'cancel' }, { disabled: false }]);
    act('other');
    expect(component.showEntryConsentPopup).toBe(true);
    act('entry-privacy-accept');
    expect(component.hasEntryConsent).toBe(true);
    component.openEntryConsentPopup();
    expect(component.entryPrivacyDocumentConfig().actions[0].label).toBe('privacy.consent.revoke');
    act('entry-privacy-reject');
    expect(component.hasEntryConsent).toBe(false);
    component.privacyPolicy.activeRevision.mockReturnValue({ ...revision, version: 2 });
    component.openEntryConsentPopup();
    expect(component.entryPrivacyDocumentConfig().selectedSectionIds).toEqual([]);
  });

  it('keeps privacy controls disabled until loading or saving finishes', async () => {
    const { component } = documentEntry();
    component.privacyPolicy.state = () => null;
    component.loadEntryContent = vi.fn();
    component.openEntryConsentPopup();
    expect(component.loadEntryContent).toHaveBeenCalledOnce();
    const config = component.entryPrivacyDocumentConfig();
    expect(config.loading).toBe(true);
    expect(config.actions[1].disabled).toBe(true);
    config.onClose();
    expect(component.showEntryConsentPopup).toBe(true);
    component.entryPrivacyLoading = false;
    component.entryPrivacySaving = true;
    expect(component.entryPrivacyDocumentConfig().actions).toMatchObject([
      { disabled: true }, { disabled: true, progress: { state: 'loading' } }
    ]);
    component.entryConsentViewOnly = true;
    expect(component.entryPrivacyDocumentConfig().actions).toMatchObject([
      { label: 'saving', disabled: true, progress: { state: 'loading' } }
    ]);
    await component.saveEntryPrivacyChoices([]);
    await component.acceptEntryConsent();
    expect(component.hasEntryConsent).toBe(false);
    component.entryPrivacySaving = false;
    component.entryPrivacySaveError = 'Storage full';
    expect(component.entryPrivacyDocumentConfig()).toMatchObject({ statusTone: 'error', statusMessage: 'Storage full' });
  });

  it('shows Terms while waiting for the first revision and closes from the viewer', () => {
    const component = entry();
    component.ensureDocumentViewerLoaded = vi.fn();
    component.termsPolicy = { loading: vi.fn(() => false), prepareOpen: vi.fn() };
    component.helpCenter = { activeTermsRevision: vi.fn(() => null), activeTermsVersionLabel: () => 'v1' };
    component.landingArticlesLoading = true;
    component.openEntryTermsPopup();
    expect(component.ensureDocumentViewerLoaded).toHaveBeenCalledOnce();
    expect(component.termsPolicy.prepareOpen).toHaveBeenCalledOnce();
    expect(component.entryTermsDocumentConfig()).toMatchObject({ open: true, loading: true });
    component.helpCenter.activeTermsRevision.mockReturnValue({ summary: 'Terms', sections: [] });
    expect(component.entryTermsDocumentConfig()).toMatchObject({ title: 'Terms', loading: false });
    component.termsPolicy.loading.mockReturnValue(true);
    expect(component.entryTermsDocumentConfig().loading).toBe(true);
    component.entryTermsDocumentConfig().onClose();
    expect(component.showEntryTermsPopup).toBe(false);
  });

  it('blocks HTTP consent before or during a disconnected request and ignores obsolete completion', async () => {
    environment.activitiesDataSource = 'http';
    const component = entry();
    component.entryNetworkUnavailable = true;
    component.openEntryConsentPopup();
    expect(component.showEntryConsentPopup).toBe(false);
    expect(await component.ensureEntryConsent()).toBe(false);
    component.entryNetworkUnavailable = false;
    component.entryPrivacyLoading = true;
    component.loadEntryContent = vi.fn(async () => { component.entryNetworkUnavailable = true; });
    expect(await component.ensureEntryConsent()).toBe(false);
    expect(component.loadEntryContent).toHaveBeenCalledOnce();
    component.landingContentRequestToken = 2;
    component.finishEntryPrivacyLoad(1);
    expect(component.entryPrivacyLoading).toBe(true);
    expect(component.showEntryConsentPopup).toBe(false);
  });

  it('keeps acceptance disabled for an unavailable or empty document', async () => {
    const { component } = documentEntry();
    component.privacyPolicy.activeRevision.mockReturnValue(null);
    component.openEntryConsentPopup();
    expect(component.entryPrivacyDocumentConfig().actions[1].disabled).toBe(true);
    component.saveEntryPrivacyApprovalState(['stats']);
    expect(localStorage.getItem(APP_STORAGE_KEYS.optionalPrivacyApprovals)).toBeNull();
    await component.acceptEntryConsent();
    expect(component.hasEntryConsent).toBe(false);
    expect(component.showEntryConsentPopup).toBe(true);
    component.privacyPolicy.activeRevision.mockReturnValue({ id: 'privacy', version: 2, sections: [] });
    expect(component.entryPrivacyDocumentConfig().actions[1].disabled).toBe(true);
  });
});
