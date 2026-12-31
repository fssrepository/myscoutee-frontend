import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { environment } from '../../../../../../environments/environment';

import type { HelpCenterStateDto, IdeaPostDto } from '../../../contracts';
import { WorkspaceHttpHelpService } from '../help/workspace-help-center.service';
import { HttpIdeaPostsService } from './idea-posts.service';
import { HttpLandingContentService } from './landing-content.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';

describe('HttpLandingContentService', () => {
  const get = vi.fn();
  const normalizeExternalState = vi.fn();
  const normalizePosts = vi.fn();
  let language: string;

  beforeEach(() => {
    language = 'en';
    get.mockReset();
    normalizeExternalState.mockReset().mockReturnValue(helpCenterState());
    normalizePosts.mockReset();
    TestBed.configureTestingModule({
      providers: [
        HttpLandingContentService,
        { provide: I18nService, useValue: { currentLanguage: () => language } },
        { provide: HttpClient, useValue: { get } },
        { provide: WorkspaceHttpHelpService, useValue: { normalizeExternalState } },
        { provide: HttpIdeaPostsService, useValue: { normalizePosts } }
      ]
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('keeps explanation requests scoped to the requested language and optional workspace', async () => {
    const service = TestBed.inject(HttpLandingContentService);
    const explanation = helpCenterState();
    get.mockReturnValue(of(explanation));
    await service.loadExplanationState('start', 'de', 'work');
    expect(get).toHaveBeenLastCalledWith(expect.stringContaining('/landing/explanation'), {
      params: { contextKey: 'start', lang: 'de', groupId: 'work' }
    });
    expect(normalizeExternalState).toHaveBeenCalledWith(explanation, 'explanation');
    await service.loadExplanationState('home', 'hu');
    expect(get).toHaveBeenLastCalledWith(expect.any(String), { params: { contextKey: 'home', lang: 'hu' } });
  });

  it('requests a fresh workspace preview without dropping country or access information', async () => {
    const slide = { id: 'one' };
    const country = { code: 'DE' };
    const loginAvailability = {
      eligible: false, partitionKey: 'eu', message: 'Unavailable', securityGateEnabled: true
    };
    get.mockReturnValue(of({ slides: [slide], supportedCountries: [country], loginAvailability }));
    normalizePosts.mockReturnValue([]);
    const state = await TestBed.inject(HttpLandingContentService).loadContent('work');
    expect(get).toHaveBeenCalledWith(expect.stringContaining('/landing/content'), {
      headers: { 'Cache-Control': 'no-cache' }, params: { lang: 'en', groupId: 'work' }
    });
    expect(normalizePosts).toHaveBeenCalledWith([]);
    expect(state).toMatchObject({
      groupId: 'work', slides: [slide], supportedCountries: [country],
      loginAvailability: { ...loginAvailability, locationRequired: false }
    });
    expect(state.slides?.[0]).not.toBe(slide);
    expect(state.supportedCountries?.[0]).not.toBe(country);
  });

  it('distinguishes the default workspace from an explicit Dating request', async () => {
    const service = TestBed.inject(HttpLandingContentService);
    normalizePosts.mockReturnValue([]);
    get.mockReturnValueOnce(of({ groupId: 'myscoutee-work' })).mockReturnValueOnce(of({ groupId: null }));
    expect((await service.loadContent()).groupId).toBe('myscoutee-work');
    expect((await service.loadContent(null)).groupId).toBeNull();
    expect(get.mock.calls.map(call => call[1].params)).toEqual([{ lang: 'en' }, { lang: 'en', groupId: '' }]);
  });

  it('uses the default API path and normalizes incomplete availability and empty content', async () => {
    const configured = environment.apiBaseUrl;
    try {
      Reflect.deleteProperty(environment, 'apiBaseUrl');
      const service = TestBed.runInInjectionContext(() => new HttpLandingContentService());
      get.mockReturnValueOnce(of({ loginAvailability: {} })).mockReturnValueOnce(of(null));
      normalizePosts.mockReturnValue([]);
      expect((await service.loadContent()).loginAvailability).toEqual({
        eligible: true, partitionKey: null, message: null, securityGateEnabled: false, locationRequired: false
      });
      expect(get).toHaveBeenCalledWith('/api/landing/content', expect.any(Object));
      expect(await service.loadContent()).toMatchObject({
        slides: [], supportedCountries: [], ideas: [], ideasTotal: 0, loginAvailability: null
      });
    } finally { environment.apiBaseUrl = configured; }
  });

  it('preserves the all-published total alongside the featured preview', async () => {
    const preview = [post('featured-article')];
    get.mockReturnValue(of({ ideas: preview, ideasTotal: 21 }));
    normalizePosts.mockReturnValue(preview);

    const state = await TestBed.inject(HttpLandingContentService).loadContent();

    expect(state.ideas).toEqual(preview);
    expect(state.ideasTotal).toBe(21);
  });

  it('never reports a malformed total below the normalized preview size', async () => {
    const preview = [post('featured-a'), post('featured-b')];
    get.mockReturnValue(of({ ideas: preview, ideasTotal: -5 }));
    normalizePosts.mockReturnValue(preview);

    const state = await TestBed.inject(HttpLandingContentService).loadContent();

    expect(state.ideasTotal).toBe(2);
  });

  it.each(['en', 'hu'])('requests the same selected %s language as the UI', async lang => {
    const languages = vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB', 'hu-HU']);
    try {
      language = lang;
      get.mockReturnValue(of({ ideas: [], ideasTotal: 0 }));
      normalizePosts.mockReturnValue([]);
      await TestBed.inject(HttpLandingContentService).loadContent();
      expect(get).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('/landing/content'), {
        headers: { 'Cache-Control': 'no-cache' }, params: { lang }
      });
    } finally {
      languages.mockRestore();
    }
  });
});

function helpCenterState(): HelpCenterStateDto {
  return {
    activeRevision: null,
    revisions: [],
    auditTrail: [],
    availableLanguages: [],
    guideFields: []
  };
}

function post(id: string): IdeaPostDto {
  return {
    id,
    contentKey: id,
    lang: 'en',
    languageLabel: 'English',
    title: id,
    excerpt: `${id} excerpt`,
    contentHtml: `<p>${id}</p>`,
    imageUrl: '',
    imageUrls: [],
    featured: true,
    published: true,
    trashed: false,
    trashedAtIso: '',
    trashedByUserId: '',
    submittedAtIso: '2026-07-20T10:00:00.000Z',
    createdAtIso: '2026-07-20T10:00:00.000Z',
    createdByUserId: 'admin',
    updatedAtIso: '2026-07-20T10:00:00.000Z',
    updatedByUserId: 'admin'
  };
}
