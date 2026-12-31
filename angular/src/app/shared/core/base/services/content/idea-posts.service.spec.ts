import '@angular/compiler';

import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { TRANSPORT_ADAPTERS } from '../../product-adapters';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { IdeaPostAdminPageResultDto, IdeaPostDto } from '../../../contracts/content/publishing.interface';
import { IdeaPostsService } from './idea-posts.service';

afterEach(() => TestBed.resetTestingModule());

describe('IdeaPostsService admin pagination', () => {
  it('starts fresh for an empty publication list and treats unrecognized article languages as English', async () => {
    const post = { ...ideaPost('old'), lang: undefined };
    const service = ideaPostsServiceWith(vi.fn().mockResolvedValue(adminPage([])), {
      restorePost: vi.fn().mockResolvedValue(post)
    });
    service.applyPublishedPosts([]);
    await service.loadAdminPostsPage('admin', 'unknown');
    await service.restorePost('old', 'admin');
    expect(service.adminPostById('old')).toEqual(post);
    expect(service.posts()).toEqual([]);
  });

  it('updates the landing feed by ID while publishing, trashing and restoring a loaded draft', async () => {
    const draft = ideaPost('draft');
    const published = { ...draft, published: true, featured: true };
    const trashed = { ...published, trashed: true };
    const load = vi.fn().mockResolvedValue(adminPage([draft]));
    const service = ideaPostsServiceWith(load, {
      savePost: vi.fn().mockResolvedValue(published),
      deletePost: vi.fn().mockResolvedValue(trashed), restorePost: vi.fn().mockResolvedValue(published)
    });
    await service.loadAdminPostsPage('admin');
    const saved = await service.savePost({ ...draft, actorUserId: 'admin' });
    expect(service.adminPostSync()).toMatchObject({ previous: draft, actor: 'admin', post: published });
    saved.imageUrls.push('changed');
    expect(service.adminPostById(draft.id)).toEqual(published);
    expect(service.posts()).toEqual([published]);
    service.clearAdminPostSync();
    expect(service.adminPostSync()).toBeNull();
    await service.deletePost(draft.id, 'admin');
    expect(service.posts()).toEqual([]);
    expect(service.adminIdeaInfoCards()[0].menuActions).toEqual(['restore']);
    await service.restorePost(draft.id, 'admin');
    expect(service.publishedIdeaInfoCards()[0].id).toBe('entry-idea:draft');
    expect(service.adminIdeaInfoCards()[0].menuActions).toContain('unfeature');
    service.clearAdminPosts();
    expect(service.adminPostById(draft.id)).toBeNull();
  });

  it('keeps the language and group of the published collection even after deleting its last article', async () => {
    const post = { ...ideaPost('one'), workspaceGroupId: 'a', published: true };
    const savePost = vi.fn().mockResolvedValueOnce({ ...post, workspaceGroupId: 'b' })
      .mockResolvedValueOnce({ ...post, lang: 'de' }).mockResolvedValueOnce(post).mockResolvedValueOnce(post);
    const service = ideaPostsServiceWith(vi.fn().mockResolvedValue(adminPage([])), {
      deletePost: vi.fn().mockResolvedValue({ ...post, trashed: true }), savePost
    });
    service.applyPublishedPosts([post]);
    await service.loadAdminPostsPage('admin');
    await service.deletePost(post.id, 'admin');
    const request = { ...post, actorUserId: 'admin' };
    await service.savePost(request);
    await service.loadAdminPostsPage('admin', 'de');
    await service.savePost(request);
    await service.savePost(request);
    await service.savePost({ ...request, actorUserId: 'former' });
    expect(service.posts()).toEqual([]);
    expect(service.adminPosts()).toEqual([{ ...post, lang: 'de' }]);
  });

  it('keeps admin and published snapshots sorted and isolated from article edits', async () => {
    const a = { ...ideaPost('a'), published: true };
    const b = { ...ideaPost('b'), submittedAtIso: '2026-10-12', published: true };
    const hidden = { ...a, id: 'hidden', trashed: true };
    const draft = ideaPost('draft');
    const loadAdminPosts = vi.fn().mockResolvedValue([a, b]);
    const loadPublishedPosts = vi.fn().mockResolvedValue([a, b, hidden, draft]);
    const service = ideaPostsServiceWith(vi.fn(), { loadAdminPosts, loadPublishedPosts });
    const data = await service.loadPublishedPosts('en', 'group');
    expect(loadPublishedPosts).toHaveBeenCalledWith('en', 'group');
    expect(data).toEqual([b, a]);
    data[0].imageUrls.push('local');
    expect(service.posts()).toEqual([b, a]);
    const admin = await service.loadAdminPosts('admin');
    expect(admin).toEqual([b, a]);
    admin[1].title = 'mutated';
    expect(service.adminPosts()).toEqual([b, a]);
    const pending = service.loadAdminPosts('former');
    service.clearAdminPosts();
    await pending;
    expect(service.adminPosts()).toEqual([]);
    expect(await service.loadAdminPostsSnapshot('admin')).toEqual([b, a]);
  });

  it('passes through paging and cancellation, cleaning up missing totals and blank cursors', async () => {
    const post = ideaPost('one');
    const loadPublishedPostsPage = vi.fn()
      .mockResolvedValueOnce({ records: [post], total: 4, nextCursor: ' page-2 ' })
      .mockResolvedValueOnce({ records: [], nextCursor: '' })
      .mockResolvedValue({ records: [], total: -1 });
    const service = ideaPostsServiceWith(vi.fn(), { loadPublishedPostsPage });
    const signal = new AbortController().signal;
    const result = await service.loadPublishedIdeaCardsPage({ page: 1 }, { lang: 'es', signal });
    expect(loadPublishedPostsPage).toHaveBeenCalledWith('es', { page: 1 }, signal);
    expect(result).toMatchObject({ items: [{ id: 'entry-idea:one' }], total: 4, nextCursor: 'page-2' });
    expect(await service.loadPublishedIdeaCardsPage()).toEqual({ items: [], total: 0, nextCursor: null });
    expect(await service.loadPublishedPostsPage('en')).toEqual({ records: [], total: 0, nextCursor: null });
  });

  it('uses the same cover and caption for the card and its article detail', () => {
    const service = ideaPostsServiceWith(vi.fn());
    const post = ideaPost('one');
    const [card, external] = service.adminIdeaInfoCards([
      { ...post, imageUrl: '/assets/logo/heart.png?v=2', contentHtml: '<img src="assets/logo/heart.webp"><img src="/assets/articles/community-fault.webp">' },
      { ...post, imageUrl: 'https://example.org/photo.png' }
    ]);
    expect(card.eagerDetail?.contentHtml).toContain('assets/idea/article-fallback.svg');
    expect(card.imageUrl).toBe(card.eagerDetail?.imageUrl);
    expect(external.imageUrl).toBe('https://example.org/photo.png');
    const legacy = { ...post, imageUrl: undefined, imageUrls: ['photo'], contentHtml: undefined } as unknown as IdeaPostDto;
    expect(service.adminIdeaInfoCard(legacy).eagerDetail).toMatchObject({ contentHtml: '', imageUrl: 'photo' });
    expect(service.adminIdeaInfoCard({ ...legacy, imageUrls: [] }).imageUrl).toContain('article-fallback.svg');
  });

  it('keeps trashed records out of the other filters', () => {
    const service = ideaPostsServiceWith(vi.fn());
    const post = ideaPost('draft');
    expect(service.adminPostMatchesFilter(post, 'all')).toBe(true);
    expect(service.adminPostMatchesFilter(post, 'drafts')).toBe(true);
    expect(service.adminPostMatchesFilter(post, 'published')).toBe(false);
    expect(service.adminPostMatchesFilter(post, 'featured')).toBe(false);
    expect(service.adminPostMatchesFilter({ ...post, trashed: true }, 'trashed')).toBe(true);
    expect(service.adminPostMatchesFilter({ ...post, trashed: true }, 'all')).toBe(false);
  });

  it('discards an old page after switching profiles or list languages', async () => {
    let finish!: (value: IdeaPostAdminPageResultDto) => void;
    const pending = new Promise<IdeaPostAdminPageResultDto>(resolve => finish = resolve);
    const latest = { ...ideaPost('new'), lang: 'hu' };
    const load = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(adminPage([latest]));
    const service = ideaPostsServiceWith(load);
    const previous = service.loadAdminPostsPage('personal', 'en');
    await service.loadAdminPostsPage('group', 'hu');
    finish(adminPage([ideaPost('late')]));
    await previous;
    expect(service.adminPosts()).toEqual([latest]);
  });

  it('merges just the incoming page and article without reprocessing 300 loaded records', async () => {
    const rows = Array.from({ length: 300 }, (_, index) => ideaPost(String(index)));
    const changed = { ...rows[2], title: 'Edited' };
    const load = vi.fn().mockResolvedValueOnce(adminPage(rows)).mockResolvedValueOnce(adminPage([ideaPost('extra')]));
    const service = ideaPostsServiceWith(load, { savePost: vi.fn().mockResolvedValue(changed) });
    await service.loadAdminPostsPage('admin');
    const before = service.adminPosts();
    const compare = vi.spyOn(service as any, 'compareAdminPosts');
    await service.loadAdminPostsPage('admin', 'en', { cursor: 'next' });
    await service.savePost({ ...changed, actorUserId: 'admin' });
    expect(compare).not.toHaveBeenCalled();
    expect(service.adminPosts()).toHaveLength(301);
    expect(service.adminPosts().find(post => post.id === '2')).toEqual(changed);
    expect(before.find(post => post.id === '2')?.title).toBe('Article');
  });

  it('retains published articles outside the visible draft page after an edit', async () => {
    const visible = { ...ideaPost('public'), published: true };
    const draft = ideaPost('draft');
    const service = ideaPostsServiceWith(vi.fn().mockResolvedValue(adminPage([draft])), {
      savePost: vi.fn().mockResolvedValue(draft)
    });
    service.applyPublishedPosts([visible]);
    await service.loadAdminPostsPage('admin', 'en', { status: 'drafts' });
    await service.savePost({ ...draft, actorUserId: 'admin' });
    expect(service.posts()).toEqual([visible]);
  });

  it('does not reset loaded posts when an offset page has no cursor', async () => {
    const post = ideaPost('article-1');
    const loadAdminPostsPage = vi.fn()
      .mockResolvedValueOnce(adminPage([post]))
      .mockResolvedValueOnce(adminPage([]));
    const service = ideaPostsServiceWith(loadAdminPostsPage);

    await service.loadAdminPostsPage('admin', 'en', { page: 0, pageSize: 10 });
    await service.loadAdminPostsPage('admin', 'en', { page: 1, pageSize: 10 });

    expect(service.adminPosts()).toEqual([post]);
  });
});

describe('IdeaPostsService card captions', () => {
  it('uses UI keys while preserving article content', () => {
    const service = ideaPostsServiceWith(vi.fn());
    const post = { ...ideaPost('article'), featured: true, published: true, title: 'Cancel' };
    const [card] = service.publishedIdeaInfoCards([post]);
    expect(card).toMatchObject({ title: 'Cancel', titleLines: 1, textSize: 'large' });
    expect(card.leadingIcon).toBeUndefined();
    expect(card.metaRows).toHaveLength(1);
    const [adminCard] = service.adminIdeaInfoCards([post]);
    expect(adminCard.titleLines).toBeUndefined();
    expect(adminCard.textSize).toBeUndefined();
    expect(card.description).toBe(post.excerpt);
    expect(card.placeholderLabel).toBe('no.image');
    expect(card.footerChips).toEqual([{ label: 'read.more', actionId: 'viewArticle' }]);
    expect(card.mediaEnd).toMatchObject({ label: 'featured', selectedLabel: 'featured', ariaLabel: 'featured.article' });
  });

  it('reuses the date formatter across card/detail projections without changing the labels', () => {
    const OriginalFormatter = Intl.DateTimeFormat;
    const expected = new OriginalFormatter(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
      .format(new Date('2026-09-04T10:00:00.000Z'));
    const formatter = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function(locales, options) {
      return new OriginalFormatter(locales, options);
    });
    try {
      const service = ideaPostsServiceWith(vi.fn());
      const posts = [ideaPost('article-1'), ideaPost('article-2')];
      for (const card of [...service.publishedIdeaInfoCards(posts), ...service.adminIdeaInfoCards(posts)]) {
        expect(card.metaRows).toEqual([expected]);
        expect(card.eagerDetail?.dateLabel).toBe(expected);
      }
      expect(formatter).toHaveBeenCalledTimes(1);
    } finally {
      formatter.mockRestore();
    }
  });

  it('translates missing-date captions before placing them beside article data', () => {
    const service = ideaPostsServiceWith(vi.fn());
    const post = { ...ideaPost('article'), submittedAtIso: '', updatedAtIso: '', createdAtIso: '' };
    const [card] = service.publishedIdeaInfoCards([post]);
    expect(card.metaRows).toEqual(['Friss cikk']);
    expect(card.eagerDetail?.dateLabel).toBe('Friss cikk');
    expect(service.adminIdeaInfoCards([post])[0].metaRows).toEqual(['Nincs dátum']);
  });

  it.each([
    { published: true, trashed: true, label: 'trashed' },
    { published: false, trashed: false, label: 'draft' },
    { published: true, trashed: false, label: 'published' }
  ])('uses the $label key for the admin status', ({ published, trashed, label }) => {
    const service = ideaPostsServiceWith(vi.fn());
    const [card] = service.adminIdeaInfoCards([{ ...ideaPost('article'), published, trashed }]);
    expect(card.mediaStart).toMatchObject({ label, ariaLabel: label });
  });
});

function ideaPostsServiceWith(loadAdminPostsPage: () => Promise<IdeaPostAdminPageResultDto>, methods = {}) {
  const adapter = { loadAdminPostsPage, ...methods };
  const i18n = { translate: (key: string) => key === 'fresh.article' ? 'Friss cikk' : key === 'no.date' ? 'Nincs dátum' : key };
  TestBed.configureTestingModule({ providers: [IdeaPostsService,
    { provide: SessionService, useValue: {} },
    { provide: I18nService, useValue: i18n },
    { provide: TRANSPORT_ADAPTERS, useValue: { reference: () => adapter } }
  ] });
  return TestBed.inject(IdeaPostsService);
}

function adminPage(records: IdeaPostDto[]): IdeaPostAdminPageResultDto {
  return {
    records,
    total: records.length,
    nextCursor: null,
    counts: {
      all: records.length,
      featured: 0,
      published: 0,
      drafts: records.length,
      trashed: 0
    }
  };
}

function ideaPost(id: string): IdeaPostDto {
  return {
    id,
    contentKey: id,
    lang: 'en',
    languageLabel: 'English',
    title: 'Article',
    excerpt: 'Article excerpt',
    contentHtml: '<p>Article</p>',
    imageUrl: '',
    imageUrls: [],
    featured: false,
    published: false,
    trashed: false,
    trashedAtIso: '',
    trashedByUserId: '',
    submittedAtIso: '2026-09-04T10:00:00.000Z',
    createdAtIso: '2026-09-04T10:00:00.000Z',
    createdByUserId: 'admin',
    updatedAtIso: '2026-09-04T10:00:00.000Z',
    updatedByUserId: 'admin'
  };
}
