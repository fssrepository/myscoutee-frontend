import { signal, type WritableSignal } from '@angular/core';
import '@angular/compiler';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DialogStore, ImageGalleryStore, UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { I18nService, IdeaPostsService } from '../../../shared/core';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';

import type { IdeaPostDto } from '../../../shared/core/contracts/content/publishing.interface';
import { AdminIdeaEditorPopupComponent } from './admin-idea-editor-popup.component';

describe('Article HTML clipboard', () => {
  it('prefers article HTML over a plain image link and respects the selected content language', () => {
    const component = Object.create(AdminIdeaEditorPopupComponent.prototype);
    const url = 'https://example.org/cover.png';
    expect(component.htmlFromClipboardPayload('<p>Cover</p>', url)).toBe('<p>Cover</p>');
    expect(component.htmlFromClipboardPayload('', url)).toBe('<img src="' + url + '" alt="">');
    expect(component.htmlFromClipboardPayload('', 'indexeddb:preview')).toBe('indexeddb:preview');
    expect(component.contentLanguageMenuLabel('de-DE')).toBe('🇩🇪 Deutsch');
    expect(component.contentLanguageMenuLabel('unknown')).toBe('🇬🇧 English');
  });

  it.each(['text/plain', 'text/html'])('cleans %s after merging it with the article draft', type => {
    const component = Object.create(AdminIdeaEditorPopupComponent.prototype);
    const draft = { contentHtml: '<p>Intro</p>' };
    component.draft = signal(draft);
    component.formatPastedHtml({
      preventDefault: vi.fn(),
      clipboardData: { getData: (key: string) => key === type ? '<a href="javascript:bad()">Read</a><img src="/photo.png" onload="bad()">' : '' }
    });
    expect(draft.contentHtml).toBe('<p>Intro</p>\n<a>Read</a>\n<img src="/photo.png">');
  });

  it('removes active content before generating article excerpts and preview images', () => {
    const component = Object.create(AdminIdeaEditorPopupComponent.prototype);
    const html = '<p onmouseover="bad()">Hello <b>reader</b></p><script>bad()</script>';
    expect(component.excerptFromHtml(html)).toBe('Hello reader');
    const url = 'https://example.org/a.png';
    const preview = component.expandPlainImageLinksInHtml(html + '<p>Photo: ' + url + '.</p><code>' + url + '</code>');
    expect(preview).toBe('<p>Hello <b>reader</b></p><p>Photo: <img src="' + url + '" alt="">.</p><code>' + url + '</code>');
  });

  it('keeps rich content at the start of an article and uses plain text inside attributes', () => {
    const draft = { contentHtml: '<p>Body</p>' };
    const component = Object.create(AdminIdeaEditorPopupComponent.prototype) as AdminIdeaEditorPopupTestView;
    component.draft = signal<unknown>(draft);
    const target = document.createElement('textarea');
    const paste = (offset: number) => {
      target.value = draft.contentHtml;
      target.setSelectionRange(offset, offset);
      const preventDefault = vi.fn();
      component.formatPastedHtml({
        target, preventDefault,
        clipboardData: { getData: (type: string) => type === 'text/html' ? '<strong>Start</strong>' : 'Start' }
      } as unknown as ClipboardEvent);
      expect(preventDefault).toHaveBeenCalledOnce();
    };
    paste(0);
    expect(draft.contentHtml).toContain('<strong>Start</strong>');
    expect(draft.contentHtml.indexOf('Start')).toBeLessThan(draft.contentHtml.indexOf('Body'));
    draft.contentHtml = '<p title="">Body</p>';
    paste(draft.contentHtml.indexOf('""') + 1);
    expect(draft.contentHtml).toContain('title="Start"');
  });
});

describe('AdminIdeaEditorPopupComponent SmartList actions', () => {
  it('upserts the converted post in place and removes the prefixed key when the filter changes', () => {
    const post = ideaPost('article-1');
    const list = { upsertConvertedVisibleItem: vi.fn(), removeVisibleItemByIdentity: vi.fn() };
    const component = Object.assign(Object.create(AdminIdeaEditorPopupComponent.prototype), {
      ideaSmartList: list, ideaFilter: signal('all'),
      ideaPosts: { adminPostMatchesFilter: (_: IdeaPostDto, filter: string) => filter === 'all' }
    });
    component.syncIdeaPostInSmartList(post.id, post);
    expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
    expect(list.upsertConvertedVisibleItem).toHaveBeenCalledExactlyOnceWith(post, { loadedRange: 'before-or-within' });
    component.ideaFilter.set('trashed');
    component.syncIdeaPostInSmartList(post.id, post);
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledExactlyOnceWith('idea:article-1');
  });

  it('resolves a cached visible card from its SmartList source item', () => {
    const post = ideaPost('article-1');
    const sourceItemSnapshot = vi.fn(() => post);
    const component = Object.create(AdminIdeaEditorPopupComponent.prototype) as AdminIdeaEditorPopupTestView;
    component.ideaSmartList = { sourceItemSnapshot };

    const result = component.ideaPostFromCard({
      id: 'idea:article-1',
      eagerDetail: { id: 'article-1' }
    });

    expect(sourceItemSnapshot).toHaveBeenCalledWith('idea:article-1');
    expect(result).toBe(post);
  });

  it('keeps the stable content key and HTML in a publication update', async () => {
    const post = {
      ...ideaPost('article-1'),
      contentKey: 'stable-content-key',
      contentHtml: '<p>Stable</p><figure><img src="/media/public?key=stable"></figure>',
      published: false,
      trashed: false
    };
    const { posts, dialog, view } = articleEditor();
    const savePost = posts.savePost.mockResolvedValue({ ...post, published: true });
    view.togglePublishedFromCard(post);
    await dialog.open.mock.calls[0][0].onConfirm();

    expect(savePost).toHaveBeenCalledWith(expect.objectContaining({
      id: 'article-1',
      contentKey: 'stable-content-key',
      contentHtml: post.contentHtml,
      published: true
    }));
  });
});

interface AdminIdeaEditorPopupTestView {
  ideaSmartList: {
    sourceItemSnapshot: (identity: string) => unknown;
  };
  draft: WritableSignal<unknown>;
  formatPastedHtml: (event: ClipboardEvent) => void;
  ideaPostFromCard: (card: {
    id: string;
    eagerDetail: { id: string };
  }) => IdeaPostDto | null;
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
    trashed: true,
    trashedAtIso: '2026-09-04T10:00:00.000Z',
    trashedByUserId: 'admin',
    submittedAtIso: '2026-09-04T10:00:00.000Z',
    createdAtIso: '2026-09-04T10:00:00.000Z',
    createdByUserId: 'admin',
    updatedAtIso: '2026-09-04T10:00:00.000Z',
    updatedByUserId: 'admin'
  };
}

function articleEditor() {
  const activePopup = signal<string | null>('idea-editor');
  const activeUserId = signal('admin');
  const admin = { activePopup, closePopup: vi.fn(() => activePopup.set(null)) };
  const i18n = {
    currentLanguage: () => 'en', revision: signal(0), translate: (key: string) => key, translateParams: (key: string) => key
  };
  const dialog = { open: vi.fn() };
  const gallery = { open: vi.fn(), close: vi.fn() };
  const posts = {
    adminPostSync: signal<{ actor: string; post: IdeaPostDto; previous: IdeaPostDto | null } | null>(null),
    clearAdminPostSync: vi.fn(),
    clearAdminPosts: vi.fn(), adminPostById: vi.fn(), loadAdminPostsSnapshot: vi.fn(), savePost: vi.fn(),
    loadAdminPostsPage: vi.fn().mockResolvedValue({ records: [], counts: {}, total: 0, nextCursor: null }),
    adminIdeaInfoCard: vi.fn(), adminIdeaInfoCards: vi.fn(() => []), deletePost: vi.fn(), restorePost: vi.fn(),
    ideaDateLabel: vi.fn(() => 'Sep 4, 2026'),
    adminPostMatchesFilter: IdeaPostsService.prototype.adminPostMatchesFilter
  };
  TestBed.configureTestingModule({ providers: [
    { provide: WorkspaceUserProfileStore, useValue: { activeUserId } },
    { provide: AdminMenuStore, useValue: admin },
    { provide: IdeaPostsService, useValue: posts },
    { provide: AppRuntimeStore, useValue: { isDataSourceAvailable: () => true } },
    { provide: DialogStore, useValue: dialog },
    { provide: ImageGalleryStore, useValue: gallery },
    { provide: I18nService, useValue: i18n },
    { provide: UI_TRANSLATIONS, useValue: i18n }
  ] });
  const fixture = TestBed.createComponent(AdminIdeaEditorPopupComponent);
  const view = fixture.componentInstance as any;
  return { view, fixture, admin, activeUserId, dialog, gallery, posts };
}

describe('Admin article translations', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('keeps unsaved text on a load failure and creates a translation only after an empty result', async () => {
    const { view, posts } = articleEditor();
    await view.startEditing({ ...ideaPost('one'), imageUrls: ['photo'] });
    const draft = view.draft();
    draft.title = 'Unsaved headline';
    posts.loadAdminPostsSnapshot.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
    await view.selectDraftContentLanguage('hu');
    expect(view.editorError()).toBe('article.language.load.error');
    expect(view.draft()).toBe(draft);
    expect(view.draft().title).toBe('Unsaved headline');
    expect(view.draftContentLang()).toBe('en');
    expect(view.translationRequest()).toBeNull();
    await view.selectDraftContentLanguage('hu-HU');
    expect(view.draft()).toMatchObject({ title: '', id: null, contentKey: 'one', imageUrls: ['photo'] });
    expect(view.draft().contentHtml).toContain('Írd le');
    expect(view.draftContentLang()).toBe('hu');
    expect(view.editorError()).toBe('');
  });

  it.each(['resolve', 'reject'])('ignores a late translation %s while editing a different article', async outcome => {
    const { view, posts } = articleEditor();
    await view.startEditing(ideaPost('one'));
    let finish!: () => void;
    posts.loadAdminPostsSnapshot.mockReturnValueOnce(new Promise((resolve, reject) => {
      finish = () => outcome === 'resolve'
        ? resolve([{ ...ideaPost('one-de'), contentKey: 'one', lang: 'de' }])
        : reject(new Error('gone'));
    }));
    const first = view.selectDraftContentLanguage('de');
    await view.startEditing(ideaPost('two'));
    finish();
    await first;
    expect(view.draft().id).toBe('two');
    expect(view.draftContentLang()).toBe('en');
    expect(view.editorError()).toBe('');
    expect(view.translationRequest()).toBeNull();
  });

  it('displays the language error in the open form and blocks saves during the pending request', async () => {
    const { view, posts, fixture } = articleEditor();
    await view.startEditing(ideaPost('one'));
    let fail!: (reason: Error) => void;
    posts.loadAdminPostsSnapshot.mockReturnValueOnce(new Promise((_, reject) => fail = reject));
    const pending = view.selectDraftContentLanguage('hu');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.idea-editor-form-loading-overlay')).toBeTruthy();
    await view.saveDraft();
    expect(posts.savePost).not.toHaveBeenCalled();
    fail(new Error('offline'));
    await pending;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('form [role="alert"]')?.textContent).toContain('article.language.load.error');
    expect(fixture.nativeElement.querySelector('.idea-editor-form-loading-overlay')).toBeFalsy();
  });

  it('updates cached translations by ID and content key, keeping editor images independent', async () => {
    const { view, posts } = articleEditor();
    const source = ideaPost('source');
    const translated = { ...source, id: 'translated', lang: 'de', imageUrls: ['photo', 'photo', 'other'] };
    posts.loadAdminPostsSnapshot.mockResolvedValueOnce([translated]);
    await view.startEditing(source);
    await view.selectDraftContentLanguage('de');
    expect(view.draft()).toMatchObject({ id: translated.id, imageUrls: ['photo', 'other'] });
    view.draft().imageUrls.push('draft-only');
    await view.startEditing(source);
    await view.selectDraftContentLanguage('de');
    expect(view.draft().imageUrls).toEqual(['photo', 'other']);
    view.cachePost({ ...translated, id: 'replacement' });
    view.cachePost({ ...translated, contentKey: 'next' });
    await view.startEditing(source);
    await view.selectDraftContentLanguage('de');
    expect(view.draft().id).toBe('replacement');
    view.cachePost({ ...translated, contentKey: 'moved' });
    await view.startEditing(ideaPost('moved'));
    await view.selectDraftContentLanguage('de');
    expect(view.draft().id).toBe('translated');
    expect(posts.loadAdminPostsSnapshot).toHaveBeenCalledOnce();
  });

  it('prevents a cached translation from being reused under another workspace profile', async () => {
    const { view, posts, activeUserId } = articleEditor();
    const source = ideaPost('source');
    posts.loadAdminPostsSnapshot.mockResolvedValueOnce([{ ...source, id: 'translated', lang: 'hu' }])
      .mockResolvedValueOnce([]);
    await view.startEditing(source);
    await view.selectDraftContentLanguage('hu');
    expect(view.draft().id).toBe('translated');
    activeUserId.set('other');
    await view.startEditing(source);
    await view.selectDraftContentLanguage('hu');
    expect(posts.loadAdminPostsSnapshot).toHaveBeenLastCalledWith('other', 'hu');
    expect(view.draft().id).toBeNull();
  });

  it.each(['resolve', 'reject'])('does not close a newer draft on a late save %s', async outcome => {
    const { view, posts } = articleEditor();
    const post = ideaPost('source');
    let finish!: () => void;
    posts.savePost.mockReturnValueOnce(new Promise((resolve, reject) => {
      finish = () => outcome === 'resolve' ? resolve(post) : reject(new Error('offline'));
    }));
    await view.startEditing(post);
    const saving = view.saveDraft();
    await view.startNew();
    const fresh = view.draft();
    finish();
    await saving;
    expect(view.draft()).toBe(fresh);
    expect(view.editorError()).toBe('');
    expect(view.saving()).toBe(false);
  });

  it('only loads the requested translation while the original profile and draft remain current', async () => {
    const { view, posts, activeUserId } = articleEditor();
    await view.selectDraftContentLanguage('es');
    await view.startNew();
    await view.selectDraftContentLanguage('en');
    await view.selectDraftContentLanguage('es');
    expect(view.draftContentLang()).toBe('es');
    expect(posts.loadAdminPostsSnapshot).not.toHaveBeenCalled();
    await view.startEditing(ideaPost('one'));
    posts.loadAdminPostsSnapshot.mockResolvedValue([{ ...ideaPost('old'), contentKey: 'one', lang: 'hu' }]);
    const pending = view.selectDraftContentLanguage('hu');
    expect(view.articleSaveMenuItems()[0].disabled).toBe(true);
    activeUserId.set('other');
    await pending;
    expect(view.draft()).toBeNull();
    activeUserId.set('admin');
    expect(view.draft().id).toBe('one');
    const closed = view.selectDraftContentLanguage('hu');
    view.closeEditor();
    await closed;
    expect(view.draft()).toBeNull();
    expect(view.translationRequest()).toBeNull();
  });

  it('retains failed submissions for retry and reuses the normalized draft pictures for preview and save', async () => {
    const { view, posts, gallery } = articleEditor();
    const images = ['cover', ' a ', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const source = { ...ideaPost('one-hu'), lang: 'hu', contentKey: '', imageUrl: 'cover', imageUrls: images };
    await view.startEditing(source);
    expect(view.draft()).toMatchObject({ contentKey: 'one', imageUrls: ['cover', 'a', 'b', 'c', 'd', 'e', 'f', 'g'] });
    expect(view.draftContentLanguageLabel()).toBe('Magyar');
    await view.openDraftPreview();
    expect(view.viewerPost()).toMatchObject({ lang: 'hu', imageUrl: 'cover', imageUrls: view.draft().imageUrls });
    const model = view.viewer().popup;
    model.onAction();
    expect(gallery.open).toHaveBeenCalledWith(expect.objectContaining({ readOnly: true, uploadEntityId: source.id }));
    model.onClose(new Event('click'));
    posts.savePost.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(source);
    await view.saveDraft();
    expect(view.editorError()).toBe('article.save.error');
    expect(view.draft().id).toBe(source.id);
    expect(await view.saveDraft()).toBe(source);
    expect(view.draft()).toBeNull();
    expect(view.editorError()).toBe('');
    expect(source.imageUrls).toEqual(images);
  });

  it('updates only the changed card and applies the category deltas to existing counts', async () => {
    const { view, posts, fixture } = articleEditor();
    const draft = { ...ideaPost('one'), trashed: false };
    const published = { ...draft, title: 'Published', published: true, featured: true };
    const list = { upsertConvertedVisibleItem: vi.fn(), removeVisibleItemByIdentity: vi.fn() };
    view.ideaSmartList = list;
    view.ideaFilterCounts.set({ all: 300, published: 100, featured: 5, drafts: 200, trashed: 0 });
    await view.openViewer(draft);
    posts.adminPostSync.set({ actor: 'admin', post: published, previous: draft });
    fixture.detectChanges();
    expect(list.upsertConvertedVisibleItem).toHaveBeenCalledWith(published, { loadedRange: 'before-or-within' });
    expect(view.viewerPost().title).toBe('Published');
    expect(view.ideaFilterCounts()).toMatchObject({ all: 300, published: 101, featured: 6, drafts: 199 });
    expect(posts.clearAdminPostSync).toHaveBeenCalledOnce();
    view.ideaSmartList = list;
    view.applyIdeaPostSync({ ...published, trashed: true }, published);
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledWith('idea:one');
    expect(view.ideaFilterCounts()).toMatchObject({ all: 299, published: 100, featured: 5, trashed: 1 });
    view.applyIdeaPostSync({ ...published, lang: 'hu' }, null);
    expect(list.upsertConvertedVisibleItem).toHaveBeenCalledOnce();
  });

  it('ignores a page that arrives after changing filters and retains counts from the current page', async () => {
    const { view, posts } = articleEditor();
    let finish!: (value: object) => void;
    posts.loadAdminPostsPage.mockReturnValueOnce(new Promise(resolve => finish = resolve))
      .mockResolvedValueOnce({ records: [], counts: { drafts: 2, all: 5 }, total: 2, nextCursor: 'next' });
    const first = view.loadIdeaPostsPage({ page: 0 });
    view.setIdeaFilter('drafts');
    view.setIdeaFilter('drafts');
    const page = await view.loadIdeaPostsPage({ page: 1, pageSize: 2, cursor: 'a', filters: { status: 'drafts' } });
    expect(posts.loadAdminPostsPage).toHaveBeenLastCalledWith('admin', 'en', {
      status: 'drafts', page: 1, pageSize: 2, cursor: 'a'
    });
    expect(page).toMatchObject({ total: 2, nextCursor: 'next', items: [] });
    finish({ records: [ideaPost('one')], counts: { all: 1 }, total: 1 });
    expect((await first).items).toEqual([]);
    expect(view.ideaFilterCounts().all).toBe(5);
    expect(view.filterCount()).toBe(2);
    expect(view.loading()).toBe(false);
  });

  it('surfaces current page errors, leaving a closed popup clean', async () => {
    const { view, posts, admin, fixture } = articleEditor();
    posts.loadAdminPostsPage.mockRejectedValue(new Error('offline'));
    await expect(view.loadIdeaPostsPage({})).rejects.toThrow('offline');
    expect(view.error()).toBe('article.load.error');
    const next = view.loadIdeaPostsPage({});
    admin.activePopup.set(null);
    fixture.detectChanges();
    await expect(next).rejects.toThrow('offline');
    expect(view.error()).toBe('');
    expect(view.loading()).toBe(false);
  });

  it('uses the five article filters for empty lists and keeps a stable day and card identity', async () => {
    const { view, posts } = articleEditor();
    const config = view.ideaSmartListConfig;
    const post = ideaPost('post');
    const card = { id: 'idea:post', eagerDetail: { id: post.id, sortAtIso: post.submittedAtIso } };
    posts.adminIdeaInfoCard.mockReturnValue(card);
    expect(config.converter.convert(post)).toBe(card);
    expect(config.trackBy(5, card)).toBe(card.id);
    expect(config.groupBy({})).toBe('no.date');
    expect(config.groupBy(card)).toContain('2026');
    expect(config.groupBy(card)).not.toBe('no.date');
    expect(config.emptyLabel({})).toBe('No articles');
    expect(config.emptyDescription({})).toContain('first landing article');
    const reload = vi.fn();
    view.ideaSmartList = { reload };
    await view.load();
    const popup = view.ideaEditorPopupModel();
    const select = (filter: string) => popup.onMenuSelect({itemSelect: {context: {filter}, sourceEvent: new Event('click')}});
    popup.onMenuSelect({itemSelect: {}});
    select('all');
    expect(reload).toHaveBeenCalledOnce();
    const expected = [
      ['featured', 'No featured articles', 'star action'],
      ['published', 'No published articles', 'card menu'],
      ['drafts', 'No draft articles', 'republished'],
      ['trashed', 'No trashed articles', 'restored']
    ];
    for (const [filter, title, action] of expected) {
      select(filter);
      expect(view.ideaQuery().filters.status).toBe(filter);
      expect(config.emptyLabel(view.ideaQuery())).toBe(title);
      expect(config.emptyDescription(view.ideaQuery())).toContain(action);
    }
    expect(view.ideaQuery().filters.revision).toBe(5);
    expect(view.postStatusLabel(post)).toBe('trashed');
    expect(view.postStatusLabel({ ...post, trashed: false })).toBe('draft');
    expect(view.postStatusLabel({ ...post, trashed: false, published: true })).toBe('published');
  });

  it('closes the menu, viewer, editor and article list in escape order', async () => {
    const { view, admin } = articleEditor();
    const escape = () => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      view.onEscape(event);
      return event.defaultPrevented;
    };
    const popup = view.ideaEditorPopupModel();
    popup.onAction({action: { id: 'other' }});
    expect(view.draft()).toBeNull();
    popup.onAction({action: { id: 'idea-new' }, sourceEvent: new Event('click')});
    expect(view.draft().contentHtml).toContain('Describe');
    await view.openDraftPreview();
    expect(view.viewerPost()?.id).toBe('draft-preview');
    const menu = document.createElement('app-admin-idea-editor-popup');
    menu.innerHTML = '<div class="app-menu-host--open"></div>';
    document.body.append(menu);
    try {
      expect(escape()).toBe(true);
      expect(view.viewerPost()?.id).toBe('draft-preview');
    } finally { menu.remove(); }
    expect(escape()).toBe(true);
    expect(view.viewer()).toBeNull();
    expect(view.draft()).not.toBeNull();
    expect(escape()).toBe(true);
    expect(view.draft()).toBeNull();
    expect(admin.closePopup).not.toHaveBeenCalled();
    expect(escape()).toBe(true);
    expect(admin.closePopup).toHaveBeenCalledOnce();
    expect(escape()).toBe(false);
  });

  it('shows a read-only gallery for a viewer with photos and releases its token on close', async () => {
    const { view, gallery } = articleEditor();
    const post = { ...ideaPost('one'), imageUrls: ['photo'], contentHtml: '<p>Text</p>' };
    const token = {};
    gallery.open.mockReturnValue(token);
    await view.openViewer(post, new Event('click'));
    const viewer = view.viewer();
    expect(viewer.popup.headerActions[0].id).toBe('gallery');
    expect(viewer.html).toContain('Text');
    viewer.popup.onAction();
    expect(gallery.open).toHaveBeenCalledWith(expect.objectContaining({
      uploadEntityId: post.id, images: ['photo'], readOnly: true
    }));
    viewer.popup.onClose(new Event('click'));
    expect(gallery.close).toHaveBeenCalledWith(token);
    expect(view.viewer()).toBeNull();
    view.ideaEditorPopupModel().onClose();
  });

  it('changes list language once, clears stale counts and starts a draft in that language', async () => {
    const { view, posts } = articleEditor();
    const reload = vi.fn();
    view.ideaSmartList = { reload };
    view.ideaFilterCounts.set({ all: 8 });
    const input = (language: string, scope = 'list') => ({ context: {language, scope}, sourceEvent: new Event('click') });
    view.onContentLanguageMenuSelect({});
    view.onContentLanguageMenuSelect(input('en'));
    view.saving.set(true);
    view.onContentLanguageMenuSelect(input('hu'));
    view.saving.set(false);
    expect(reload).not.toHaveBeenCalled();
    const popup = view.ideaEditorPopupModel();
    popup.onMenuSelect({itemSelect: input('hu-HU')});
    expect(view.selectedContentLang()).toBe('hu');
    expect(view.filterCount()).toBe(0);
    expect(reload).toHaveBeenCalledOnce();
    await view.startNew();
    expect(view.draft().contentHtml).toContain('Írd le');
    expect(view.draftContentLanguageLabel()).toBe(view.selectedContentLanguageLabel());
    view.onContentLanguageMenuSelect(input('hu', 'form'));
    popup.onMenuSelect({itemSelect: input('hu', 'form')});
    expect(posts.loadAdminPostsSnapshot).not.toHaveBeenCalled();
    posts.savePost.mockResolvedValue(ideaPost('saved'));
    popup.onMenuSelect({itemSelect: {context: {action: 'save'}, sourceEvent: new Event('click')}});
    await vi.waitFor(() => expect(view.draft()).toBeNull());
    expect(posts.savePost).toHaveBeenCalledWith(expect.objectContaining({lang: 'hu'}));
  });

  it.each([
    ['publish', false, false, 'publish.article.question', 'accent'],
    ['unpublish', true, true, 'unpublish.article.question', 'danger'],
    ['feature', true, false, 'feature.article.question', 'accent'],
    ['unfeature', true, true, 'remove.featured.article.question', 'danger']
  ] as const)('applies %s from the card without replacing the unsaved title', async (id, published, featured, title, tone) => {
    const { view, posts, dialog } = articleEditor();
    const post = { ...ideaPost('one'), trashed: false, published, featured };
    posts.adminPostById.mockReturnValue(post);
    const card = { id: 'idea:one', eagerDetail: { id: post.id } };
    const [option] = view.infoCardMenuItems(card, { actions: [id] });
    await view.startEditing(post);
    view.draft().title = 'Unsaved';
    await view.openViewer(post);
    view.onIdeaDispatchedMenuSelect(option);
    const confirm = dialog.open.mock.calls[0][0];
    expect(confirm).toMatchObject({ title, confirmTone: tone, failureMessage: 'article.' + id + '.error' });
    const flags = { published: id !== 'unpublish', featured: id === 'feature' };
    posts.savePost.mockResolvedValue({ ...post, ...flags });
    const pending = confirm.onConfirm();
    expect(view.editorPopup().headerControls[0].items[0]).toMatchObject({
      disabled: true, progress: { state: 'loading', shape: 'circle' }
    });
    await pending;
    expect(view.editorPopup().subtitle).toBe(id === 'publish' ? 'published' : 'draft');
    expect(view.editorPopup().headerControls[0].items[0].progress).toBeNull();
    expect(posts.savePost).toHaveBeenCalledWith(expect.objectContaining({ ...flags, actorUserId: 'admin',
      title: post.title, contentHtml: post.contentHtml, contentKey: post.contentKey }));
    expect(view.viewerPost()).toMatchObject(flags);
    expect(view.draft()).toMatchObject({ featured: flags.featured, published: id === 'publish', title: 'Unsaved' });
    expect(view.saving()).toBe(false);
  });

  it('restores a trashed article and only clears the matching draft and viewer on deletion', async () => {
    const { view, dialog, posts } = articleEditor();
    const post = ideaPost('one');
    const card = { id: 'idea:one', eagerDetail: { id: post.id } };
    posts.adminPostById.mockReturnValue(post);
    view.onIdeaDispatchedMenuSelect({});
    view.onIdeaCardMenuAction(card, { actionId: 'viewArticle' });
    expect(view.viewerPost()?.id).toBe(post.id);
    view.onIdeaCardMenuAction(card, { actionId: 'restore' });
    const restored = { ...post, trashed: false };
    posts.restorePost.mockResolvedValue(restored);
    await dialog.open.mock.calls[0][0].onConfirm();
    expect(posts.restorePost).toHaveBeenCalledWith(post.id, 'admin');
    expect(view.viewerPost().trashed).toBe(false);
    posts.adminPostById.mockReturnValue(restored);
    view.onIdeaCardMenuAction(card, { actionId: 'edit' });
    expect(view.draft().id).toBe(post.id);
    await view.openViewer(restored);
    view.onIdeaCardMenuAction(card, { actionId: 'delete' });
    await dialog.open.mock.calls[1][0].onConfirm();
    expect(posts.deletePost).toHaveBeenCalledWith(post.id, 'admin');
    expect(view.viewerPost()).toBeNull();
    expect(view.draft()).toBeNull();
    expect(view.saving()).toBe(false);
  });

  it('ignores unknown actions and unavailable article transitions', async () => {
    const { view, dialog } = articleEditor();
    const trashed = ideaPost('post');
    const draft = { ...trashed, trashed: false };
    expect(view.infoCardMenuItems({}, {})).toEqual([]);
    expect(view.infoCardMenuItems({}, { actions: ['unknown'] })).toEqual([]);
    expect(view.infoCardMenuItems({}, { actions: ['viewArticle', 'edit'] }).map((o: any) => o.palette)).toEqual(['blue', 'violet']);
    view.onIdeaCardMenuAction({}, {actionId: 'delete'});
    view.togglePublishedFromCard(trashed);
    view.toggleFeaturedFromCard(trashed);
    view.toggleFeaturedFromCard(draft);
    await view.restorePost(draft);
    view.saving.set(true);
    await view.restorePost(trashed);
    expect(dialog.open).not.toHaveBeenCalled();
  });

  it.each(['publish', 'feature', 'restore', 'delete'])('drops an old %s confirmation after the active profile changes', async actionId => {
    const { view, dialog, activeUserId, posts } = articleEditor();
    const post = { ...ideaPost('one'), trashed: actionId === 'restore', published: actionId === 'feature' };
    posts.adminPostById.mockReturnValue(post);
    view.onIdeaCardMenuAction({ id: 'idea:one', eagerDetail: post }, { actionId });
    const confirm = dialog.open.mock.calls[0][0];
    activeUserId.set('another-profile');
    await confirm.onConfirm();
    expect(posts.savePost).not.toHaveBeenCalled();
    expect(posts.restorePost).not.toHaveBeenCalled();
    expect(posts.deletePost).not.toHaveBeenCalled();
  });

  it.each(['publish', 'restore', 'delete', 'feature'])('surfaces the %s error and allows retry', async actionId => {
    const { view, dialog, posts } = articleEditor();
    const post = { ...ideaPost('one'), trashed: actionId === 'restore', published: actionId === 'feature' };
    posts.adminPostById.mockReturnValue(post);
    const operation = actionId === 'restore' ? posts.restorePost : actionId === 'delete' ? posts.deletePost : posts.savePost;
    operation.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(post);
    view.onIdeaCardMenuAction({ id: 'idea:one', eagerDetail: post }, { actionId });
    const confirm = dialog.open.mock.calls[0][0];
    const key = 'article.' + (actionId === 'delete' ? 'trash' : actionId) + '.error';
    if (actionId === 'delete') await confirm.onConfirm();
    else await expect(confirm.onConfirm()).rejects.toThrow(key);
    expect(view.error()).toBe(key);
    expect(view.saving()).toBe(false);
    expect(view.featuredPendingId()).toBeNull();
    await confirm.onConfirm();
    expect(operation).toHaveBeenCalledTimes(2);
    expect(view.error()).toBe('');
  });

  it.each(['resolve', 'reject'])('leaves a reopened article untouched after a late trash %s', async outcome => {
    const { view, dialog, posts, admin } = articleEditor();
    const post = { ...ideaPost('one'), trashed: false };
    let finish!: () => void;
    posts.deletePost.mockReturnValueOnce(new Promise((resolve, reject) => {
      finish = () => outcome === 'resolve' ? resolve(post) : reject(new Error('offline'));
    }));
    view.deletePost(post);
    const change = dialog.open.mock.calls[0][0].onConfirm();
    admin.activePopup.set(null);
    admin.activePopup.set('idea-editor');
    await view.startEditing(post);
    const draft = view.draft();
    finish();
    await change;
    expect(view.draft()).toBe(draft);
    expect(view.error()).toBe('');
    expect(view.saving()).toBe(false);
  });

  it('handles preview, menu and close actions from the draft toolbar', async () => {
    const { view } = articleEditor();
    await view.openDraftPreview();
    expect(view.viewerPost()).toBeNull();
    await view.startNew();
    const popup = view.editorPopup();
    popup.onAction({ action: { id: 'other' } });
    expect(view.viewerPost()).toBeNull();
    popup.onMenuSelect({ itemSelect: { context: { scope: 'form', language: 'de' } } });
    expect(view.draftContentLang()).toBe('de');
    view.draft().contentHtml = '  ';
    popup.onAction({ action: { id: 'article-preview' } });
    expect(view.viewerPost()).toMatchObject({ contentHtml: '<p></p>', lang: 'de', published: false });
    view.closeViewer();
    popup.onAction({ action: { id: 'article-close' } });
    expect(view.editorPopup()).toBeNull();
    await view.startNew();
    view.editorPopup().onClose(new Event('click'));
    expect(view.draft()).toBeNull();
  });

  it('closes the article viewer from a real Escape keydown', async () => {
    const { view, fixture } = articleEditor();
    fixture.detectChanges();
    await view.openViewer(ideaPost('one'));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(view.viewerPost()).toBeNull();
  });

  it('removes all sizes of a managed image and submits its removal once', async () => {
    const { view, posts } = articleEditor();
    const image = '/api/media/public?key=images%2Fowner%2Farticle%2Fupload-1%2Flarge.webp';
    view.removeDraftImage(image);
    const source = { ...ideaPost('one'), contentHtml:
      '<p>Keep this</p><figure><img src="' + image.replace('large', 'small') + '"></figure>' };
    await view.startEditing(source);
    view.removeDraftImage(image);
    view.removeDraftImage(image);
    expect(view.draft().contentHtml.trim()).toBe('<p>Keep this</p>');
    expect(view.uniqueImageUrls([null, ' ', image])).toEqual([image]);
    posts.savePost.mockResolvedValue(source);
    await view.saveDraft();
    expect(posts.savePost).toHaveBeenCalledWith(expect.objectContaining({ removedImageUrls: [image] }));
  });

  it('allows native paste when the editor or clipboard is empty', async () => {
    const { view } = articleEditor();
    const paste = { preventDefault: vi.fn() };
    view.formatPastedHtml(paste);
    await view.startNew();
    const draft = view.draft();
    draft.contentHtml = null;
    view.formatPastedHtml(paste);
    expect(paste.preventDefault).not.toHaveBeenCalled();
    expect(draft.contentHtml).toBeNull();
  });

  it('keeps punctuation and inline data intact when expanding several image links', () => {
    const { view } = articleEditor();
    const data = 'data:image/png;base64,AAAA';
    const html = view.expandPlainImageLinksInHtml('<p>See /media/public?key=cover!), now.</p><p>' + data + '</p>');
    expect(html).toBe('<p>See <img src="/media/public?key=cover" alt="">!), now.</p><p><img src="' + data + '" alt=""></p>');
    expect(view.expandPlainImageLinksInHtml(null)).toBe('');
    const long = 'a'.repeat(179);
    expect(view.excerptFromHtml('<p>' + long + 'abc</p>')).toBe(long + '...');
  });

  it('preserves the article text without a browser document', () => {
    const view = Object.create(AdminIdeaEditorPopupComponent.prototype);
    vi.stubGlobal('document', undefined);
    try {
      expect(view.hasOpenSharedMenu()).toBe(false);
      expect(view.expandPlainImageLinksInHtml(' <b>News</b> ')).toBe('<b>News</b>');
      expect(view.htmlToText('<p>One</p> <b>Two</b>')).toBe('One Two');
      expect(view.htmlToText(null)).toBe('');
    } finally { vi.unstubAllGlobals(); }
  });

  it('discards foreign notifications and counts a new article before the list mounts', () => {
    const { view, posts, fixture } = articleEditor();
    const post = { ...ideaPost('one'), trashed: false };
    view.ideaFilterCounts.set({ all: 2, drafts: 1 });
    view.applyIdeaPostSync(post, null);
    expect(view.ideaFilterCounts()).toMatchObject({ all: 3, drafts: 2 });
    posts.adminPostSync.set({ actor: 'someone-else', post, previous: null });
    fixture.detectChanges();
    expect(posts.clearAdminPostSync).toHaveBeenCalledOnce();
    expect(view.ideaFilterCounts()).toMatchObject({ all: 3, drafts: 2 });
  });

  it('handles unavailable data and older records without a submission date', async () => {
    const { view, posts } = articleEditor();
    const config = view.ideaSmartListConfig;
    expect(config.headerProgress.state()).toBe('active');
    vi.spyOn(view.runtimeStore, 'isDataSourceAvailable').mockReturnValue(false);
    expect(config.headerProgress.state()).toBe('inactive');
    config.pageSize = undefined;
    await view.loadIdeaPostsPage({});
    expect(posts.loadAdminPostsPage).toHaveBeenCalledWith('admin', 'en', expect.objectContaining({ pageSize: 24 }));
    const first = ideaPost('one');
    const draft = view.draftFromPost({ ...first, submittedAtIso: '', updatedAtIso: '' });
    expect(draft.submittedAtLocal).toBe(view.toDateTimeLocal(first.createdAtIso));
    expect(view.toDateTimeLocal('invalid')).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(Date.parse(view.fromDateTimeLocal('invalid'))).toBeGreaterThan(0);
  });

  it('uses the post index for incomplete source snapshots and the default filter for older status keys', () => {
    const { view, posts } = articleEditor();
    const post = ideaPost('one');
    view.ideaSmartList = { sourceItemSnapshot: () => ({}) };
    posts.adminPostById.mockReturnValue(post);
    expect(view.ideaPostFromCard({ id: 'idea:one', eagerDetail: { id: 'one' } })).toBe(post);
    expect(view.adminPostById(null)).toBeNull();
    view.ideaFilter.set('unknown');
    expect(view.filterLabel()).toBe('all');
    expect(view.filterIcon()).toBe('view_day');
    expect(['review', 'destructive', 'other'].map(tone => view.infoCardActionPalette({ tone })))
      .toEqual(['violet', 'danger', 'neutral']);
  });

  it('does not save a draft from the previous profile under the next user ID', async () => {
    const { view, activeUserId, posts } = articleEditor();
    await view.startEditing(ideaPost('one'));
    const draft = view.draft();
    draft.title = 'Unsaved text';
    await view.openDraftPreview();
    activeUserId.set('other');
    expect(view.editorPopup()).toBeNull();
    expect(view.viewer()).toBeNull();
    await view.saveDraft();
    expect(posts.savePost).not.toHaveBeenCalled();
    activeUserId.set('admin');
    expect(view.draft()).toBe(draft);
    posts.savePost.mockResolvedValue(ideaPost('one'));
    await view.saveDraft();
    expect(posts.savePost).toHaveBeenCalledWith(expect.objectContaining({ actorUserId: 'admin', title: 'Unsaved text' }));
  });

  it('renders a failed feature request and clears its pending state without a manual refresh', async () => {
    const { view, posts, fixture, dialog } = articleEditor();
    fixture.detectChanges();
    await fixture.whenStable();
    const post = { ...ideaPost('one'), trashed: false, published: true };
    view.toggleFeaturedFromCard(post);
    posts.savePost.mockRejectedValueOnce(new Error('offline'));
    const request = dialog.open.mock.calls[0][0].onConfirm();
    expect(view.featuredPendingId()).toBe('one');
    await expect(request).rejects.toThrow('article.feature.error');
    await fixture.whenStable();
    expect(view.featuredPendingId()).toBeNull();
    expect(fixture.nativeElement.querySelector('.idea-editor-error')?.textContent).toContain('article.feature.error');
  });
});
