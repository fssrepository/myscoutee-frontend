import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { WorkspaceHttpHelpService } from '../../../http/services/help/workspace-help-center.service';
import { WorkspaceHelpContent } from '../../builders/help/workspace-help-center-content.builder';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { HelpCenterService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/help-center.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type { HelpCenterStateDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { GroupWorkspaceContextService } from '../groups/group-workspace-context.service';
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

  it('keeps the latest editor response per document when two languages overlap', async () => {
    let finish!: (value: HelpCenterStateDto) => void;
    const loadAdminState = vi.fn().mockReturnValueOnce(new Promise<HelpCenterStateDto>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(state('terms')).mockResolvedValueOnce(state('Deutsch'));
    TestBed.configureTestingModule({ providers: [
      { provide: SessionService, useValue: {} },
      { provide: I18nService, useValue: { currentLanguage: () => 'en' } },
      { provide: TRANSPORT_ADAPTERS, useValue: { reference: () => ({ loadAdminState }) } }
    ] });
    const editor = TestBed.inject(WorkspaceHelpCenterService);
    const previous = editor.loadAdminState('admin', 'help', 'en');
    await editor.loadAdminState('admin', 'terms', 'en');
    await editor.loadAdminState('admin', 'help', 'de');
    finish(state('English'));
    expect(await previous).toEqual(state('English'));
    expect(editor.state()).toEqual(state('Deutsch'));
    expect(editor.termsState()).toEqual(state('terms'));
  });

  it('updates the chosen workspace document after save, activation and deletion', async () => {
    const adapter = {
      saveRevision: vi.fn().mockResolvedValue(state('draft')),
      activateRevision: vi.fn().mockResolvedValue(state('live')),
      deleteRevision: vi.fn().mockResolvedValue(state('deleted'))
    };
    TestBed.configureTestingModule({ providers: [
      { provide: SessionService, useValue: {} },
      { provide: I18nService, useValue: { currentLanguage: () => 'en' } },
      { provide: TRANSPORT_ADAPTERS, useValue: { reference: () => adapter } }
    ] });
    TestBed.inject(GroupWorkspaceContextService).accountUserId.set('account');
    const service = TestBed.inject(WorkspaceHelpCenterService);
    const draft = { actorUserId: 'admin', title: 'Help', description: '', summary: '', sections: [] };
    const saved = await service.saveRevision(draft);
    expect(adapter.saveRevision).toHaveBeenCalledWith(draft, 'help');
    expect(service.state()).toEqual(saved);
    expect(service.state()).not.toBe(saved);
    await service.activateRevision('one', 'admin');
    expect(adapter.activateRevision).toHaveBeenCalledWith('one', 'admin', 'help');
    expect(service.state()).toEqual(state('live'));
    await service.deleteRevision('two', 'admin');
    expect(adapter.deleteRevision).toHaveBeenCalledWith('two', 'admin', 'help');
    expect(service.state()).toEqual(state('deleted'));
  });

  it('hydrates both editor documents from one scoped HTTP read', async () => {
    const get = vi.fn().mockReturnValue(of({ ...state('Help'), explanation: state('Guide') }));
    const http = Object.assign(Object.create(WorkspaceHttpHelpService.prototype), {
      apiBaseUrl: '/api', http: { get }, content: WorkspaceHelpContent, surfaces: [{ key: 'chats', enabled: true }],
      routeDelay: { withRequestTimeout: (_: string, value: Promise<unknown>) => value }
    });
    TestBed.configureTestingModule({ providers: [
      { provide: SessionService, useValue: {} },
      { provide: I18nService, useValue: { currentLanguage: () => 'en' } },
      { provide: TRANSPORT_ADAPTERS, useValue: { reference: () => http } }
    ] });
    const editor = TestBed.inject(WorkspaceHelpCenterService);
    vi.spyOn(editor as any, 'isLocalRouteEnabled').mockReturnValue(false);
    await editor.loadAdminState(' admin ', 'help', 'en', null, true);
    expect(get).toHaveBeenCalledExactlyOnceWith('/api/admin/help', { params: { adminUserId: 'admin', lang: 'en', view: 'editor' } });
    expect(editor.state()?.availableLanguages[0].label).toBe('Help');
    expect(editor.explanationState()?.availableLanguages[0].label).toBe('Guide');
    get.mockReturnValueOnce(of(null));
    await expect(editor.loadAdminState('admin', 'terms', 'en', null, true)).rejects.toThrow('Missing editor');
    await http.loadAdminState(' ', 'explanation', 'en', 'chats');
    expect(get).toHaveBeenLastCalledWith('/api/admin/explanation', { params: { contextKey: 'chats', lang: 'en' } });
    await http.loadAdminState('admin');
  });

  it.each(['/help/active', '/explanation/active'])('keeps independent route selection when %s is local', async route => {
    const loadAdminState = vi.fn().mockResolvedValue(state('Local'));
    TestBed.configureTestingModule({ providers: [
      { provide: SessionService, useValue: {} },
      { provide: I18nService, useValue: { currentLanguage: () => 'en' } },
      { provide: TRANSPORT_ADAPTERS, useValue: { reference: () => ({ loadAdminState }) } }
    ] });
    const editor = TestBed.inject(WorkspaceHelpCenterService);
    vi.spyOn(editor as any, 'isLocalRouteEnabled').mockImplementation(value => value === route);
    await editor.loadAdminState('admin', 'help', 'en', null, true);
    expect(loadAdminState.mock.calls.map(call => call[1])).toEqual(['help', 'explanation']);
    expect(editor.explanationState()).toEqual(state('Local'));
  });

  it('sends one scoped request per revision change and encodes the revision id', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const service = TestBed.inject(WorkspaceHttpHelpService);
    const http = TestBed.inject(HttpTestingController);
    const draft = { actorUserId: 'owner', title: 'Help', description: '', summary: '', sections: [] };
    const changes = [
      { send: () => service.saveRevision(draft), method: 'POST', path: '', body: draft },
      {
        send: () => service.activateRevision('x/y', 'owner'),
        method: 'POST',
        path: '/x%2Fy/activate',
        body: { actorUserId: 'owner' }
      },
      {
        send: () => service.deleteRevision('x/y', 'owner'),
        method: 'DELETE',
        path: '/x%2Fy',
        body: { actorUserId: 'owner' }
      }
    ];
    for (const change of changes) {
      const pending = change.send();
      const request = http.expectOne(r => r.url.endsWith('/admin/help/revisions' + change.path));
      expect(request.request.method).toBe(change.method);
      expect(request.request.body).toEqual(change.body);
      request.flush(state(change.method));
      expect((await pending).availableLanguages[0].label).toBe(change.method);
    }
    http.verify();
  });
});
