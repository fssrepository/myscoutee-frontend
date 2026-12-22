import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { HelpCenterService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/help-center.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type { HelpCenterStateDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { TRANSPORT_ADAPTERS } from '../../product-adapters';
import { WorkspaceHelpCenterService } from './workspace-help-center.service';

const state = (label: string): HelpCenterStateDto => ({
  activeRevision: null, revisions: [], auditTrail: [], guideFields: [],
  availableLanguages: [{ lang: 'en', label }]
});

describe('Workspace help documents', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shares the viewer state with the editor and ignores a late response from another group', async () => {
    const loadAdminState = vi.fn().mockResolvedValue(state('old group'));
    const loadState = vi.fn().mockResolvedValue(state('new group'));
    TestBed.configureTestingModule({ providers: [
      { provide: SessionService, useValue: {} },
      { provide: I18nService, useValue: { currentLanguage: () => 'en' } },
      { provide: TRANSPORT_ADAPTERS, useValue: { reference: () => ({ loadAdminState, loadState }) } }
    ] });
    const editor = TestBed.inject(WorkspaceHelpCenterService);
    const viewer = TestBed.inject(HelpCenterService);
    expect(viewer).toBe(editor);
    editor.landingGroupId.set('first');
    viewer.applyState('privacy', state('website'));
    const earlier = editor.loadAdminState('admin');
    editor.landingGroupId.set('second');
    await earlier;
    expect(viewer.state()).toBeNull();
    await viewer.preload('help');
    expect(loadState).toHaveBeenCalledWith('help', 'en', undefined, 'second');
    expect(editor.state()).toEqual(state('new group'));
    TestBed.tick();
    editor.landingGroupId.set('third');
    TestBed.tick();
    expect(viewer.state()).toBeNull();
    expect(viewer.privacyState()).toEqual(state('website'));
  });
});
