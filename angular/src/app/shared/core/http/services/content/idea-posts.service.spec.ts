import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { environment } from '../../../../../../environments/environment';
import type { IdeaPostSaveRequestDto } from '../../../contracts/content/publishing.interface';
import { HttpIdeaPostsService } from './idea-posts.service';

const article = { id: 'one', title: 'Title', contentHtml: '<p>Article</p>' };
const save: IdeaPostSaveRequestDto = {
  ...article, actorUserId: 'owner', excerpt: 'Intro', imageUrl: '', imageUrls: [],
  featured: false, published: false, submittedAtIso: '2026-04-04T00:00:00Z'
};

describe('HTTP articles', () => {
  const withRequestTimeout = vi.fn((_route, promise, _message) => promise);
  let service: HttpIdeaPostsService;
  let http: HttpTestingController;
  const endpoint = (path: string) => http.expectOne(request => request.url === (environment.apiBaseUrl ?? '/api') + path);

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(), { provide: RouteDelayService, useValue: { withRequestTimeout } }
    ] });
    service = TestBed.inject(HttpIdeaPostsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    http.verify();
    withRequestTimeout.mockClear();
    TestBed.resetTestingModule();
  });

  it.each(['hu', 'de', 'es'])('uses a stable fallback key for a legacy %s translation', lang => {
    const translated = { ...article, lang, id: 'guide-' + lang };
    expect(service.normalizePost(translated)?.contentKey).toBe('guide');
    expect(service.normalizePost({ ...translated, contentKey: ' area-de ' })?.contentKey).toBe('area-de');
  });

  it('uses the relative API root when the deployment omits an override', async () => {
    const configured = environment.apiBaseUrl;
    try {
      Reflect.deleteProperty(environment, 'apiBaseUrl');
      const adapter = TestBed.runInInjectionContext(() => new HttpIdeaPostsService());
      const pending = adapter.loadPublishedPosts('en');
      endpoint('/landing/content').flush({ ideas: [{ ...article, imageUrls: [null, 'hero'] }] });
      expect(await pending).toMatchObject([{ imageUrls: ['hero'] }]);
    } finally { environment.apiBaseUrl = configured; }
  });

  it('scopes the landing content to the selected group and falls back to the browser language', async () => {
    vi.stubGlobal('navigator', { languages: ['en', 'de-DE'] });
    const load = service.loadPublishedPosts(undefined, 'park');
    const req = endpoint('/landing/content');
    expect(req.request.headers.get('Cache-Control')).toBe('no-cache');
    expect(req.request.params.get('groupId')).toBe('park');
    expect(req.request.params.get('lang')).toBe('de');
    req.flush({ ideas: [article, null, { id: 'no-title' }, { id: 'no-content', title: 'bad' }] });
    expect(await load).toEqual([expect.objectContaining({ id: 'one', excerpt: 'Article' })]);
    const empty = service.loadPublishedPosts('hu');
    const second = endpoint('/landing/content');
    expect(second.request.params.has('groupId')).toBe(false);
    second.flush(null);
    expect(await empty).toEqual([]);
  });

  it('requests a public page by group, language and key and handles array responses in date order', async () => {
    const load = service.loadPublishedPostsPage('es-ES', {
      contentKey: 'guide', groupId: 'park', page: -1, pageSize: 500, cursor: ' next '
    });
    const req = endpoint('/landing/articles');
    expect(Object.fromEntries(req.request.params.keys().map(k => [k, req.request.params.get(k)]))).toEqual({
      lang: 'es', groupId: 'park', contentKey: 'guide', page: '0', pageSize: '50', cursor: 'next'
    });
    req.flush([article, { ...article, id: 'later', createdAtIso: save.submittedAtIso, createdByUserId: 'author' }]);
    const result = await load;
    expect(result.records.map(record => record.id)).toEqual(['later', 'one']);
    expect(result.records[0]).toMatchObject({ updatedByUserId: 'author', submittedAtIso: save.submittedAtIso });
    expect(result).toMatchObject({ total: 2, nextCursor: null });
  });

  it('keeps server totals and cursors and tolerates missing public pages', async () => {
    const load = service.loadPublishedPostsPage('en');
    const req = endpoint('/landing/articles');
    expect(req.request.params.keys().sort()).toEqual(['lang', 'page', 'pageSize']);
    req.flush({ records: [article], total: 54, nextCursor: ' two ' });
    expect(await load).toMatchObject({ total: 54, nextCursor: 'two' });
    const empty = service.loadPublishedPostsPage(null);
    endpoint('/landing/articles').flush(null);
    expect(await empty).toEqual({ records: [], total: 0, nextCursor: null });
  });

  it('cancels the public HTTP request when the reader closes', async () => {
    const controller = new AbortController();
    const load = service.loadPublishedPostsPage('de', {}, controller.signal);
    const req = endpoint('/landing/articles');
    controller.abort();
    await expect(load).rejects.toMatchObject({ name: 'AbortError' });
    expect(req.cancelled).toBe(true);
  });

  it('loads the requested admin snapshot and leaves the actor out for a blank identifier', async () => {
    for (const actor of [' admin ', '']) {
      const load = service.loadAdminPosts(actor);
      const req = endpoint('/admin/ideas');
      expect(req.request.params.get('adminUserId')).toBe(actor.trim() || null);
      expect(req.request.params.get('lang')).toBe('en');
      req.flush([article]);
      expect(await load).toMatchObject([{ id: article.id }]);
    }
  });

  it.each([['draft', 'drafts'], ['trash', 'trashed'], ['featured', 'featured'], ['published', 'published'],
    ['drafts', 'drafts'], ['trashed', 'trashed'], ['other', 'all']])('normalizes %s and keeps global counters', async (status, filter) => {
    const load = service.loadAdminPostsPage(' owner ', 'de', { status, pageSize: 3, cursor: ' two ' });
    const req = endpoint('/admin/ideas');
    expect(req.request.params.get('status')).toBe(filter);
    expect(req.request.params.get('cursor')).toBe('two');
    expect(req.request.params.get('adminUserId')).toBe('owner');
    const counts = { all: 150, published: 135, featured: 5, drafts: 15, trashed: 4 };
    req.flush({ records: [article], counts, nextCursor: ' more ', total: 23 });
    expect(await load).toMatchObject({ counts, nextCursor: 'more', total: 23 });
  });

  it('counts legacy array responses and only fills missing or invalid counters', async () => {
    const records = [{ ...article, featured: true }, { ...article, published: false }, { ...article, trashed: true }];
    const counts = { all: 2, published: 1, featured: 1, drafts: 1, trashed: 1 };
    const load = service.loadAdminPostsPage('');
    const req = endpoint('/admin/ideas');
    expect(req.request.params.keys().sort()).toEqual(['lang', 'pageSize', 'status']);
    req.flush(records);
    expect(await load).toMatchObject({ total: 3, nextCursor: null, counts });
    const incomplete = service.loadAdminPostsPage('owner');
    endpoint('/admin/ideas').flush({ records, total: -1, counts: { all: 88, drafts: -1 } });
    expect(await incomplete).toMatchObject({ total: 3, nextCursor: null, counts: { ...counts, all: 88 } });
    const empty = service.loadAdminPostsPage('owner');
    endpoint('/admin/ideas').flush(null);
    expect(await empty).toMatchObject({ records: [], total: 0, counts: { all: 0 } });
  });

  it('normalizes pictures, author, language and excerpt without losing explicit fields', () => {
    const text = 'a'.repeat(181);
    expect(service.normalizePost({ ...article, lang: 'hu', contentHtml: text, imageUrls: [' first ', 'first', ' '],
      imageUrl: 'cover', updatedAtIso: save.submittedAtIso })).toMatchObject({
      imageUrls: ['cover', 'first'], excerpt: text.slice(0, 179) + '...', languageLabel: 'Magyar', submittedAtIso: save.submittedAtIso
    });
    expect(service.normalizePost({ ...article, languageLabel: 'Custom', imageUrls: ['cover'], excerpt: 'Intro', workspaceGroupId: 'group' }))
      .toMatchObject({ languageLabel: 'Custom', imageUrl: 'cover', excerpt: 'Intro', workspaceGroupId: 'group' });
  });

  it.each([
    ['save', 'POST', '', 'saved'],
    ['delete', 'DELETE', '/one%2Ftwo', 'moved to trash'],
    ['restore', 'POST', '/one%2Ftwo/restore', 'restored']
  ])('sends the actor on %s and rejects an empty response', async (action, method, suffix, message) => {
    const run = () => action === 'save' ? service.savePost(save) : action === 'delete'
      ? service.deletePost('one/two', 'owner') : service.restorePost('one/two', 'owner');
    const pending = run();
    const req = endpoint('/admin/ideas' + suffix);
    expect(req.request.method).toBe(method);
    expect(req.request.body).toEqual(action === 'save' ? save : { actorUserId: 'owner' });
    req.flush(article);
    expect(await pending).toMatchObject(article);
    expect(withRequestTimeout).toHaveBeenCalledWith('/admin/ideas', expect.any(Promise), expect.stringContaining('timed out'));
    const invalid = run();
    endpoint('/admin/ideas' + suffix).flush(null);
    await expect(invalid).rejects.toThrow('Idea post could not be ' + message);
  });
});
