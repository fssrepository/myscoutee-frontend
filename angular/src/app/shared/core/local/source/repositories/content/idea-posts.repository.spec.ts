import { TestBed } from '@angular/core/testing';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { IdeaPostDto } from '../../../../contracts/content/publishing.interface';
import { IDEA_POSTS_TABLE_NAME } from '../../entity/content/idea-posts.entity';
import { LocalIdeaPostsMapper } from '../../mappers';
import { LocalIdeaPostsService } from '../../services/content/idea-posts.service';
import { LocalIdeaPostsRepository } from './idea-posts.repository';

describe('LocalIdeaPostsRepository public pages', () => {
  let memoryDb: WorkspaceLocalMemoryDb;
  let repository: LocalIdeaPostsRepository;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    memoryDb = TestBed.inject(WorkspaceLocalMemoryDb);
    await memoryDb.resetStorage();
    repository = TestBed.inject(LocalIdeaPostsRepository);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('filters in the repository before sorting and cursor pagination', () => {
    seedPosts([
      post('article-a', '2026-07-18T10:00:00.000Z'),
      post('article-b', '2026-07-18T10:00:00.000Z'),
      post('article-c', '2026-07-17T10:00:00.000Z'),
      post('draft', '2026-07-20T10:00:00.000Z', { published: false }),
      post('trashed', '2026-07-20T09:00:00.000Z', { trashed: true }),
      post('hungarian', '2026-07-20T08:00:00.000Z', { lang: 'hu' })
    ]);

    const first = repository.queryPublishedPostPage('en', { page: 0, pageSize: 2 });
    const second = repository.queryPublishedPostPage('en', { page: 1, pageSize: 2, cursor: first.nextCursor });

    expect(first.records.map(item => item.id)).toEqual(['article-b', 'article-a']);
    expect(first.total).toBe(3);
    expect(first.nextCursor).toBe('en:2');
    expect(second.records.map(item => item.id)).toEqual(['article-c']);
    expect(second.total).toBe(3);
    expect(second.nextCursor).toBeNull();
  });

  it('keeps an English fallback cursor on English records across later pages', () => {
    seedPosts([
      post('english-a', '2026-07-20T12:00:00.000Z'),
      post('english-b', '2026-07-20T11:00:00.000Z'),
      post('hungarian-new', '2026-07-20T13:00:00.000Z', { lang: 'hu' })
    ]);

    const first = repository.queryPublishedPostPage('en', { pageSize: 1 });
    const continuation = repository.queryPublishedPostPage('hu', {
      pageSize: 1,
      cursor: first.nextCursor
    });

    expect(first.records.map(item => item.id)).toEqual(['english-a']);
    expect(first.nextCursor).toBe('en:1');
    expect(continuation.records.map(item => item.id)).toEqual(['english-b']);
  });

  it('keeps the local mapper limited to DTO conversion', () => {
    const draft = post('draft', '2026-07-20T10:00:00.000Z', { published: false });
    const mapped = LocalIdeaPostsMapper.toDtoPage({
      records: [draft],
      total: 1,
      nextCursor: null
    });

    expect(mapped.records.map(item => item.id)).toEqual(['draft']);
    expect(mapped.records[0]).not.toBe(draft);
    expect(mapped.records[0].imageUrls).not.toBe(draft.imageUrls);
  });

  it('returns a bounded featured preview while counting every public article', () => {
    seedPosts([
      post('regular-newest', '2026-07-20T12:00:00.000Z'),
      post('featured-new', '2026-07-20T11:00:00.000Z', { featured: true }),
      post('featured-old', '2026-07-20T10:00:00.000Z', { featured: true }),
      post('draft', '2026-07-20T13:00:00.000Z', { featured: true, published: false }),
      post('trashed', '2026-07-20T14:00:00.000Z', { featured: true, trashed: true }),
      post('hungarian', '2026-07-20T15:00:00.000Z', { featured: true, lang: 'hu' })
    ]);

    const preview = repository.queryPublishedFeaturedPostPreview('en', 1);

    expect(preview.records.map(item => item.id)).toEqual(['featured-new']);
    expect(preview.total).toBe(3);
    expect(preview.nextCursor).toBeNull();
  });

  it.each(['de', 'es'])('keeps %s public pages and cursors in the requested language', lang => {
    seedPosts([
      post('en', '2026-07-20T13:00:00Z'),
      post('latest', '2026-07-20T12:00:00Z', { lang }),
      post('older', '2026-07-20T11:00:00Z', { lang })
    ]);
    const first = repository.queryPublishedPostPage(lang, { pageSize: 1 });
    expect(first.records.map(item => item.id)).toEqual(['latest']);
    expect(first.nextCursor).toBe(lang + ':1');
    const next = repository.queryPublishedPostPage(lang, { cursor: first.nextCursor });
    expect(next.records.map(item => item.id)).toEqual(['older']);
  });

  it('uses the same workspace for admin results and counters without leaking other articles', () => {
    seedPosts([
      post('global', '2026-07-20T12:00:00Z'),
      post('other', '2026-07-20T12:00:00Z', { workspaceGroupId: 'other' }),
      post('live', '2026-07-20T11:00:00Z', { workspaceGroupId: 'park', featured: true }),
      post('local', '2026-07-20T10:00:00Z', { workspaceGroupId: 'park', published: false }),
      post('deleted', '2026-07-20T09:00:00Z', { workspaceGroupId: 'park', trashed: true })
    ]);
    const page = repository.queryAdminPostPage('en', { status: 'draft' }, 'park');
    expect(page.records.map(row => row.id)).toEqual(['local']);
    expect(page.counts).toEqual({ all: 2, published: 1, featured: 1, drafts: 1, trashed: 1 });
    expect(repository.queryAdminPostPage('en').records.map(row => row.id)).toEqual(['global']);
    expect(repository.queryPublishedPostPage('en', { groupId: 'park' }).records.map(row => row.id)).toEqual(['live']);
  });

  it('preserves explicit article keys and only strips language suffixes from fallback IDs', () => {
    const source = post('story-de', '2026-07-20T12:00:00Z', { contentKey: ' area-es ' });
    expect(LocalIdeaPostsMapper.toDto(source).contentKey).toBe('area-es');
    expect(LocalIdeaPostsMapper.toDto({ ...source, contentKey: '' }).contentKey).toBe('story');
  });

  it('creates an independent draft after an empty admin page without exposing rows with no language', async () => {
    const service = TestBed.inject(LocalIdeaPostsService);
    const missingLanguage = post('legacy', '2026-03-01');
    Reflect.deleteProperty(missingLanguage, 'lang');
    seedPosts([missingLanguage]);
    expect(await service.loadAdminPostsPage()).toEqual({
      records: [], nextCursor: null, total: 0,
      counts: { all: 0, published: 0, featured: 0, drafts: 0, trashed: 0 }
    });
    const saved = await service.savePost({ ...post('source', '2026-03-01'), actorUserId: 'admin',
      published: false, id: null, contentKey: '' });
    expect(saved.id).toMatch(/^idea-/);
    expect(saved.contentKey).toBe(saved.id);
    expect(repository.queryAdminPostPage('en', { status: 'drafts' }).records.map(row => row.id)).toEqual([saved.id]);
  });

  it('updates the key index after an edit and preserves the original creation metadata', () => {
    const original = post('story', '2026-07-20T12:00:00Z', { contentKey: 'key' });
    const older = post('older', '2026-07-19T12:00:00Z', { contentKey: 'key' });
    seedPosts([older, original]);
    const byKey = (contentKey: string) => repository.queryPublishedPostPage('en', { contentKey });
    expect(byKey('key').records[0]).toBe(original);
    expect(byKey('unknown')).toEqual({ records: [], total: 0, nextCursor: null });
    expect(repository.savePostSnapshot({ ...original, contentKey: 'new', submittedAtIso: '', createdByUserId: 'other' }))
      .toMatchObject({ createdByUserId: 'admin', submittedAtIso: original.submittedAtIso });
    expect(byKey('key').records[0].id).toBe('older');
    expect(byKey('new').records[0].id).toBe('story');
    expect(repository.readTable().ids).toEqual(['older', 'story']);
    repository.savePostSnapshot(original);
    expect(byKey('key').records[0].id).toBe('story');
  });

  it('keeps continuation stable for missing rows, malformed cursors and locale fallbacks', () => {
    const first = post('b', '2026-07-20T12:00:00Z');
    const second = post('a', first.submittedAtIso);
    seedPosts([first, second, post('third', '', { updatedAtIso: '', createdAtIso: '2022-01-01' }),
      post('fourth', '', { updatedAtIso: '', createdAtIso: '' }), post('fifth', '', { updatedAtIso: '2020-01-01' })]);
    expect(repository.queryPublishedPostPage('fr', { cursor: '1', pageSize: 1 }).records[0].id).toBe('a');
    for (const cursor of ['-2', 'xx:1', 'es:1', '1x']) {
      expect(repository.queryPublishedPostPage('en', { cursor }).records[0].id).toBe('b');
    }
    for (const cursor of ['bad', '{}', '{"id":" "}', '{"id":"x"}']) {
      expect(repository.queryAdminPostPage('en', { cursor }).records[0].id).toBe('b');
    }
    const cursor = repository.queryAdminPostPage('en', { pageSize: 1 }).nextCursor;
    seedPosts([second]);
    expect(repository.queryAdminPostPage('en', { cursor }).records[0].id).toBe('a');
    expect(repository.queryPublishedFeaturedPostPreview('en', 0).total).toBe(1);
  });

  it('repairs missing snapshot dates on insert and update without duplicating IDs', () => {
    const base = post('legacy', '', { updatedAtIso: '2026-01-01', createdAtIso: '', createdByUserId: '' });
    expect(repository.savePostSnapshot(base).submittedAtIso).toBe('2026-01-01');
    seedPosts([base]);
    const saved = repository.savePostSnapshot({ ...base, createdAtIso: '2025-03-01', createdByUserId: 'actor' });
    expect(saved).toMatchObject({ submittedAtIso: base.updatedAtIso, createdAtIso: '2025-03-01', createdByUserId: 'actor' });
  });

  it('separates the published snapshot, drafts and trash and invalidates them on write', async () => {
    const service = TestBed.inject(LocalIdeaPostsService);
    const row = post('story', '2026-07-20T12:00:00Z', { featured: true });
    seedPosts([row, post('draft', row.submittedAtIso, { published: false }), post('removed', row.submittedAtIso, { trashed: true })]);
    expect(await service.loadPublishedPosts('en')).toMatchObject([{ id: 'story' }]);
    expect(await service.loadPublishedPosts('hu')).toMatchObject([{ id: 'story' }]);
    expect(await service.loadAdminPosts()).toHaveLength(3);
    const page = await service.loadAdminPostsPage('', 'en', { pageSize: 1 });
    expect(page.nextCursor).toBeTruthy();
    expect(page.counts).toEqual({ all: 2, published: 1, featured: 1, drafts: 1, trashed: 1 });
    const deleted = await service.deletePost(' story ');
    expect(deleted).toMatchObject({ trashed: true, published: false, featured: false, trashedByUserId: 'admin' });
    expect(await service.loadPublishedPosts('en')).toEqual([]);
    const restored = await service.restorePost('story');
    expect(restored).toMatchObject({ trashed: false, published: false, featured: false, trashedByUserId: '' });
    expect(await service.loadAdminPostsPage()).toMatchObject({ nextCursor: null, counts: { drafts: 2, published: 0 } });
    const saved = await service.savePost({ ...row, actorUserId: 'admin', title: 'Edited' });
    expect(saved.title).toBe('Edited');
    expect(await service.loadPublishedFeaturedPostPreview('es')).toMatchObject({ records: [{ title: 'Edited' }] });
    expect(await service.loadPublishedPostsPage('de')).toMatchObject({ records: [{ title: 'Edited' }] });
    expect(await service.loadPublishedPostsPage('de', { contentKey: row.contentKey })).toMatchObject({ records: [] });
  });

  it('refuses edits outside the workspace and reports missing records', async () => {
    const service = TestBed.inject(LocalIdeaPostsService);
    const row = post('secret', '2026-01-01', { workspaceGroupId: 'other' });
    seedPosts([row]);
    await expect(service.savePost({ ...row, actorUserId: 'admin' })).rejects.toThrow('Forbidden');
    await expect(service.deletePost(row.id, 'admin')).rejects.toThrow('Forbidden');
    await expect(service.restorePost(row.id, 'admin')).rejects.toThrow('Forbidden');
    await expect(service.deletePost(' ')).rejects.toThrow('required');
    await expect(service.deletePost('absent')).rejects.toThrow('trash');
    await expect(service.restorePost('absent')).rejects.toThrow('restored');
    await expect(service.restorePost(' ')).rejects.toThrow('restored');
    expect(repository.readTable().byId[row.id]).toEqual(row);
  });

  it('reads legacy articles with incomplete media, authors or dates', () => {
    const legacy = LocalIdeaPostsMapper.toDto({} as IdeaPostDto);
    expect(legacy).toMatchObject({ id: '', title: 'Untitled idea', imageUrls: [], createdByUserId: '', updatedAtIso: '' });
    expect(Date.parse(legacy.submittedAtIso)).toBeGreaterThan(0);
    const missing = { ...post('story', ''), updatedAtIso: '2026-01-01', imageUrls: ['photo'] };
    expect(LocalIdeaPostsMapper.toDto(missing)).toMatchObject({ submittedAtIso: '2026-01-01', imageUrl: 'photo' });
    expect(LocalIdeaPostsMapper.toDtoPage({ records: [], total: 0, nextCursor: null }).total).toBe(0);
    const opts = { id: 'translated-hu', nowIso: '2026-01-01' };
    const limited = LocalIdeaPostsMapper.toRecord({ ...missing, imageUrl: 'cover', actorUserId: 'admin',
      submittedAtIso: 'invalid', excerpt: 'x'.repeat(200), imageUrls: [' ', 'cover', ...Array.from({ length: 30 }, (_, i) => String(i))] }, opts);
    expect(limited.excerpt).toBe('x'.repeat(179) + '...');
    expect(limited.submittedAtIso).toBe('invalid');
    expect(limited.imageUrl).toBe('cover');
    expect(limited.imageUrls).toHaveLength(24);
    const partial = { imageUrls: [null, 'first'] } as unknown as Parameters<typeof LocalIdeaPostsMapper.toRecord>[0];
    expect(LocalIdeaPostsMapper.toRecord(partial, opts)).toMatchObject({ title: 'Untitled idea', imageUrl: 'first', createdByUserId: 'admin' });
  });

  it('upserts a saved post snapshot without reloading the table', () => {
    seedPosts([post('existing', '2026-07-20T10:00:00.000Z')]);
    const saved = post('new-article', '2026-07-20T12:00:00.000Z', { published: false });

    expect(repository.savePostSnapshot(saved)).toEqual(saved);
    expect(memoryDb.read()[IDEA_POSTS_TABLE_NAME].byId[saved.id]).toEqual(saved);
  });

  it('continues admin pages from the last sort key when newer records are inserted', () => {
    const initialPosts = [
      post('article-d', '2026-07-20T12:00:00.000Z'),
      post('article-c', '2026-07-20T11:00:00.000Z'),
      post('article-b', '2026-07-20T10:00:00.000Z'),
      post('article-a', '2026-07-20T09:00:00.000Z')
    ];
    seedPosts(initialPosts);

    const first = repository.queryAdminPostPage('en', { status: 'all', pageSize: 2 });
    seedPosts([
      post('article-new', '2026-07-20T13:00:00.000Z'),
      ...initialPosts
    ]);
    const second = repository.queryAdminPostPage('en', {
      status: 'all',
      pageSize: 2,
      cursor: first.nextCursor
    });

    expect(first.records.map(item => item.id)).toEqual(['article-d', 'article-c']);
    expect(first.nextCursor).not.toBeNull();
    expect(second.records.map(item => item.id)).toEqual(['article-b', 'article-a']);
    expect(second.nextCursor).toBeNull();
  });

  it('does not substitute English featured cards when the requested language has regular articles', async () => {
    seedPosts([
      post('hungarian-regular', '2026-07-20T12:00:00.000Z', { lang: 'hu' }),
      post('english-featured', '2026-07-20T11:00:00.000Z', { featured: true })
    ]);

    const preview = await TestBed.inject(LocalIdeaPostsService)
      .loadPublishedFeaturedPostPreview('hu');

    expect(preview.records).toEqual([]);
    expect(preview.total).toBe(1);
  });

  function seedPosts(posts: readonly IdeaPostDto[]): void {
    memoryDb.write(state => ({
      ...state,
      [IDEA_POSTS_TABLE_NAME]: {
        seeded: true,
        byId: Object.fromEntries(posts.map(item => [item.id, item])),
        ids: posts.map(item => item.id)
      }
    }));
  }
});

function post(
  id: string,
  submittedAtIso: string,
  overrides: Partial<IdeaPostDto> = {}
): IdeaPostDto {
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
    featured: false,
    published: true,
    trashed: false,
    trashedAtIso: '',
    trashedByUserId: '',
    submittedAtIso,
    createdAtIso: submittedAtIso,
    createdByUserId: 'admin',
    updatedAtIso: submittedAtIso,
    updatedByUserId: 'admin',
    ...overrides
  };
}
