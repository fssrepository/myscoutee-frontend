import { ARTICLE_FALLBACK_IMAGE_URL, WORKSPACE_IMAGE_URLS } from '../../../common/workspace-images';
import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../product-adapters';
import SUPPORTED_CONTENT_LANGUAGES from '../../../common/content-languages.json';
import { computed, Injectable, inject, signal } from '@angular/core';

import type { IdeaArticleDetailDto, IdeaPostAdminFilter, IdeaPostAdminPageQueryDto, IdeaPostAdminPageResultDto, IdeaPostDto, IdeaPostPublicPageQueryDto, IdeaPostPublicPageResultDto, IdeaPostSaveRequestDto } from '../../../contracts/content/publishing.interface';
import { type PageResult, type InfoCardData, type CardMenuActionId } from '@fssrepository/myscoutee-components';

import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';

import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';

@Injectable({
  providedIn: 'root'
})
export class IdeaPostsService extends BaseRouteModeService {
  private readonly i18n = inject(I18nService);
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private static readonly PUBLIC_IDEAS_ROUTE = '/landing/articles';

  private readonly localIdeaPostsService = this.transportAdapters.reference(LOCAL_ADAPTER.IDEA_POSTS);
  private readonly httpIdeaPostsService = this.transportAdapters.reference(HTTP_ADAPTER.IDEA_POSTS);
  private readonly publishedById = signal(new Map<string, IdeaPostDto>(), { equal: () => false });
  private readonly adminById = signal(new Map<string, IdeaPostDto>(), { equal: () => false });
  private readonly adminPostSyncRef = signal<{
    actor: string; post: IdeaPostDto; previous: IdeaPostDto | null;
  } | null>(null);
  private publicationScope?: { lang: string; group: string | null };
  private adminQuery?: { actor: string; lang: string; status: string };

  // SmartList consumes pages and keyed changes directly. Only materialize a sorted list on explicit reads.
  readonly posts = computed(() => Array.from(this.publishedById().values())
    .sort((left, right) => this.sortValue(right) - this.sortValue(left)));
  readonly adminPosts = computed(() => Array.from(this.adminById().values())
    .sort((left, right) => this.compareAdminPosts(left, right)));
  readonly adminPostSync = this.adminPostSyncRef.asReadonly();

  adminPostById(id: string): IdeaPostDto | null {
    return this.adminById().get(id) ?? null;
  }

  clearAdminPosts(): void {
    this.adminQuery = undefined;
    this.adminById.set(new Map());
  }

  applyPublishedPosts(posts: readonly IdeaPostDto[]): void {
    const published = new Map<string, IdeaPostDto>();
    posts.forEach(post => {
      if (post.published && !post.trashed) published.set(post.id, this.clonePost(post));
    });
    const first = posts[0];
    this.publicationScope = first ? { lang: first.lang, group: first.workspaceGroupId ?? null } : undefined;
    this.publishedById.set(published);
  }

  async loadPublishedPosts(lang?: string | null, groupId: string | null = null): Promise<IdeaPostDto[]> {
    const posts = await this.ideaService().loadPublishedPosts(lang, groupId);
    this.applyPublishedPosts(posts);
    return this.clonePosts(this.posts());
  }

  async loadPublishedPostsPage(
    lang: string | null | undefined,
    query: IdeaPostPublicPageQueryDto = {},
    signal?: AbortSignal
  ): Promise<IdeaPostPublicPageResultDto> {
    const result = await this.publicIdeaService().loadPublishedPostsPage(lang, query, signal);
    return {
      records: this.clonePosts(result.records),
      total: Math.max(0, Math.trunc(Number(result.total) || 0)),
      nextCursor: `${result.nextCursor ?? ''}`.trim() || null
    };
  }

  async loadPublishedIdeaCardsPage(
    query: IdeaPostPublicPageQueryDto = {},
    options: { lang?: string | null; signal?: AbortSignal } = {}
  ): Promise<PageResult<InfoCardData<IdeaArticleDetailDto>>> {
    const result = await this.loadPublishedPostsPage(options.lang, query, options.signal);
    return {
      items: this.publishedIdeaInfoCards(result.records),
      total: result.total,
      nextCursor: result.nextCursor
    };
  }

  async loadAdminPosts(adminUserId: string, lang = 'en'): Promise<IdeaPostDto[]> {
    const scope = this.beginAdminQuery(adminUserId, lang, {});
    const posts = await this.loadAdminPostsSnapshot(adminUserId, lang);
    if (this.adminQuery === scope) {
      this.indexAdminPage(posts);
      this.applyPublishedPosts(posts);
    }
    return posts;
  }

  async loadAdminPostsSnapshot(adminUserId: string, lang = 'en'): Promise<IdeaPostDto[]> {
    const posts = await this.ideaService().loadAdminPosts(adminUserId, lang);
    return this.clonePosts(posts).sort((left, right) => this.compareAdminPosts(left, right));
  }

  async loadAdminPostsPage(
    adminUserId: string,
    lang = 'en',
    query: IdeaPostAdminPageQueryDto = {}
  ): Promise<IdeaPostAdminPageResultDto> {
    const scope = this.beginAdminQuery(adminUserId, lang, query);
    const page = await this.ideaService().loadAdminPostsPage(adminUserId, lang, query);
    const records = this.clonePosts(page.records).sort((left, right) => this.compareAdminPosts(left, right));
    if (this.adminQuery === scope) this.indexAdminPage(records);
    return {
      records,
      total: Math.max(0, Math.trunc(Number(page.total) || 0)),
      nextCursor: `${page.nextCursor ?? ''}`.trim() || null,
      counts: {
        all: Math.max(0, Math.trunc(Number(page.counts?.all) || 0)),
        featured: Math.max(0, Math.trunc(Number(page.counts?.featured) || 0)),
        published: Math.max(0, Math.trunc(Number(page.counts?.published) || 0)),
        drafts: Math.max(0, Math.trunc(Number(page.counts?.drafts) || 0)),
        trashed: Math.max(0, Math.trunc(Number(page.counts?.trashed) || 0))
      }
    };
  }

  async savePost(request: IdeaPostSaveRequestDto): Promise<IdeaPostDto> {
    return this.syncAdminPost(await this.ideaService().savePost(request), request.actorUserId);
  }

  async deletePost(postId: string, actorUserId: string): Promise<IdeaPostDto> {
    return this.syncAdminPost(await this.ideaService().deletePost(postId, actorUserId), actorUserId);
  }

  async restorePost(postId: string, actorUserId: string): Promise<IdeaPostDto> {
    return this.syncAdminPost(await this.ideaService().restorePost(postId, actorUserId), actorUserId);
  }

  clearAdminPostSync(): void {
    this.adminPostSyncRef.set(null);
  }

  publishedIdeaInfoCards(
    posts: readonly IdeaPostDto[] = this.posts()
  ): InfoCardData<IdeaArticleDetailDto>[] {
    return posts.map(post => this.entryIdeaInfoCard(post));
  }

  adminIdeaInfoCards(
    posts: readonly IdeaPostDto[] = this.adminPosts()
  ): InfoCardData<IdeaArticleDetailDto>[] {
    return posts.map(post => this.adminIdeaInfoCard(post));
  }

  private entryIdeaInfoCard(post: IdeaPostDto): InfoCardData<IdeaArticleDetailDto> {
    const detail = this.ideaArticleDetail(post, 'fresh.article');
    return {
      id: `entry-idea:${post.id}`,
      status: post.published ? 'published' : 'draft',
      dateIso: post.submittedAtIso,
      title: post.title,
      titleLines: 1,
      textSize: 'large',
      imageUrl: detail.imageUrl,
      placeholderLabel: 'no.image',
      metaRows: [detail.dateLabel],
      metaRowsLimit: 1,
      description: post.excerpt,
      descriptionLines: 3,
      i18nIgnoreContent: true,
      mediaEnd: post.featured
        ? {
            variant: 'badge',
            tone: 'selected',
            icon: 'star',
            label: 'featured',
            selected: true,
            selectedIcon: 'star',
            selectedLabel: 'featured',
            ariaLabel: 'featured.article',
            interactive: false
          }
        : null,
      footerChips: [
        { label: 'read.more', actionId: 'viewArticle' }
      ],
      clickable: true,
      eagerDetail: detail
    };
  }

  adminIdeaInfoCard(post: IdeaPostDto): InfoCardData<IdeaArticleDetailDto> {
    const detail = this.ideaArticleDetail(post, 'no.date');
    const statusLabel = this.adminPostStatusLabel(post);
    const publicationAction: CardMenuActionId = post.published ? 'unpublish' : 'publish';
    const featuredAction: CardMenuActionId = post.featured ? 'unfeature' : 'feature';
    const menuActions: readonly CardMenuActionId[] = post.trashed
      ? ['restore']
      : [
          'viewArticle',
          'edit',
          publicationAction,
          ...(post.published ? [featuredAction] : []),
          'delete'
        ];
    return {
      id: `idea:${post.id}`,
      localSortKey: [-this.sortValue(post), `idea:${post.id}`],
      status: post.trashed ? 'trashed' : post.published ? 'published' : 'draft',
      dateIso: post.submittedAtIso,
      title: post.title,
      imageUrl: detail.imageUrl,
      placeholderLabel: 'no.image',
      metaRows: [detail.dateLabel],
      metaRowsLimit: 1,
      description: post.excerpt,
      descriptionLines: 3,
      i18nIgnoreContent: true,
      surfaceTone: post.trashed ? 'draft' : !post.published ? 'draft' : post.featured ? 'series' : 'default',
      leadingIcon: {
        icon: post.trashed ? 'delete_outline' : post.published ? 'article' : 'drafts',
        tone: post.published && !post.trashed ? 'public' : 'pending'
      },
      mediaStart: {
        variant: 'badge',
        tone: post.trashed ? 'full' : post.published ? 'public' : 'inactive',
        icon: post.trashed ? 'delete_outline' : post.published ? 'visibility' : 'drafts',
        label: statusLabel,
        ariaLabel: statusLabel
      },
      mediaEnd: post.trashed || !post.published || !post.featured ? null : {
        variant: 'badge',
        tone: 'selected',
        icon: 'star',
        label: 'featured',
        selected: true,
        selectedLabel: 'featured',
        selectedIcon: 'star',
        ariaLabel: 'featured.article',
        interactive: false
      },
      menuActions,
      menuTitle: null,
      footerChips: [],
      clickable: false,
      eagerDetail: detail
    };
  }

  private syncAdminPost(value: IdeaPostDto, actor: string): IdeaPostDto {
    const post = this.clonePost(value);
    const scope = this.adminQuery;
    let previous: IdeaPostDto | null = null;
    if (scope?.actor === actor && scope.lang === this.normalizeLang(post.lang)) {
      previous = this.adminPostById(post.id);
      this.adminById.update(index => index.set(post.id, this.clonePost(post)));
      this.syncPublication(post);
    }
    this.adminPostSyncRef.set({ actor, previous, post });
    return post;
  }

  private syncPublication(post: IdeaPostDto): void {
    // Admin pages can be filtered. An edit must not replace the full landing feed with one page.
    const group = post.workspaceGroupId ?? null;
    const scope = this.publicationScope;
    if (scope && (scope.lang !== post.lang || scope.group !== group)) return;
    const published = this.publishedById();
    if (post.trashed || !post.published) {
      if (!published.delete(post.id)) return;
    } else {
      this.publicationScope ??= { lang: post.lang, group };
      published.set(post.id, this.clonePost(post));
    }
    this.publishedById.set(published);
  }

  adminPostMatchesFilter(post: IdeaPostDto, filter: IdeaPostAdminFilter): boolean {
    if (filter === 'trashed') {
      return post.trashed;
    }
    if (post.trashed) {
      return false;
    }
    if (filter === 'featured') {
      return post.featured;
    }
    if (filter === 'published') {
      return post.published;
    }
    if (filter === 'drafts') {
      return !post.published;
    }
    return true;
  }

  private beginAdminQuery(actor: string, language: string, query: IdeaPostAdminPageQueryDto) {
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const first = page === 0 && !query.cursor?.trim();
    const lang = this.normalizeLang(language);
    const status = query.status ?? 'all';
    if (first || this.adminQuery?.actor !== actor || this.adminQuery.lang !== lang || this.adminQuery.status !== status) {
      this.adminQuery = { actor, lang, status };
      this.adminById.set(new Map());
    }
    return this.adminQuery;
  }

  private indexAdminPage(posts: readonly IdeaPostDto[]): void {
    this.adminById.update(index => {
      posts.forEach(post => index.set(post.id, this.clonePost(post)));
      return index;
    });
  }

  private compareAdminPosts(left: IdeaPostDto, right: IdeaPostDto): number {
    return this.sortValue(right) - this.sortValue(left)
      || right.id.localeCompare(left.id);
  }

  private ideaService(): AdapterInstance<typeof LOCAL_ADAPTER.IDEA_POSTS> | AdapterInstance<typeof HTTP_ADAPTER.IDEA_POSTS> {
    return this.resolveRouteService('/ideas', this.localIdeaPostsService, this.httpIdeaPostsService);
  }

  private publicIdeaService(): AdapterInstance<typeof LOCAL_ADAPTER.IDEA_POSTS> | AdapterInstance<typeof HTTP_ADAPTER.IDEA_POSTS> {
    return this.resolveRouteService(
      IdeaPostsService.PUBLIC_IDEAS_ROUTE,
      this.localIdeaPostsService,
      this.httpIdeaPostsService
    );
  }

  private clonePost(post: IdeaPostDto): IdeaPostDto {
    return { ...post, imageUrls: [...post.imageUrls] };
  }

  private clonePosts(posts: readonly IdeaPostDto[]): IdeaPostDto[] {
    return posts.map(post => this.clonePost(post));
  }

  private ideaArticleDetail(post: IdeaPostDto, fallbackDateLabel: string): IdeaArticleDetailDto {
    return {
      id: post.id,
      contentKey: post.contentKey,
      lang: post.lang,
      title: post.title,
      excerpt: post.excerpt,
      contentHtml: this.articleContentHtml(post),
      imageUrl: this.ideaImageUrl(post),
      dateLabel: this.ideaDateLabel(post, fallbackDateLabel),
      sortAtIso: post.submittedAtIso || post.updatedAtIso || post.createdAtIso || '',
      featured: post.featured === true
    };
  }

  private sortValue(post: Pick<IdeaPostDto, 'submittedAtIso' | 'updatedAtIso' | 'createdAtIso'>): number {
    const parsed = Date.parse(post.submittedAtIso || post.updatedAtIso || post.createdAtIso || '');
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private normalizeLang(lang: string | null | undefined): string {
    const normalized = `${lang ?? ''}`.trim().toLowerCase().split('-')[0];
    return SUPPORTED_CONTENT_LANGUAGES.some(item => item.lang === normalized) ? normalized : 'en';
  }

  private ideaImageUrl(post: Pick<IdeaPostDto, 'imageUrl' | 'imageUrls'> | null): string {
    const imageUrl = `${post?.imageUrl ?? post?.imageUrls?.[0] ?? ''}`.trim();
    if (!imageUrl || this.isGenericArticleImage(imageUrl)) {
      return ARTICLE_FALLBACK_IMAGE_URL;
    }
    return WORKSPACE_IMAGE_URLS.resolveSourceUrl(imageUrl);
  }

  private articleContentHtml(post: Pick<IdeaPostDto, 'contentHtml'>): string {
    return `${post.contentHtml ?? ''}`.replace(
      /\bsrc=(["'])(\/?assets\/(?:logo\/heart\.webp|articles\/[a-z0-9-]+\.webp))\1/g,
      (_, quote, url) => {
        const image = this.isGenericArticleImage(url) ? ARTICLE_FALLBACK_IMAGE_URL : WORKSPACE_IMAGE_URLS.resolveSourceUrl(url);
        return `src=${quote}${image}${quote}`;
      }
    );
  }

  private isGenericArticleImage(imageUrl: string): boolean {
    const normalized = imageUrl
      .split(/[?#]/, 1)[0]
      .replace(/^\/+/, '')
      .toLowerCase();
    return normalized === 'assets/logo/heart.webp' || normalized === 'assets/logo/heart.png';
  }

  private dateFormatter?: Intl.DateTimeFormat;

  ideaDateLabel(
    post: Pick<IdeaPostDto, 'submittedAtIso' | 'updatedAtIso' | 'createdAtIso'> | null,
    fallback = 'no.date'
  ): string {
    const parsed = Date.parse(post?.submittedAtIso || post?.updatedAtIso || post?.createdAtIso || '');
    if (!Number.isFinite(parsed)) {
      return this.i18n.translate(fallback);
    }
    this.dateFormatter ??= new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
    return this.dateFormatter.format(parsed);
  }

  private adminPostStatusLabel(post: Pick<IdeaPostDto, 'published' | 'trashed'>): string {
    if (post.trashed) {
      return 'trashed';
    }
    if (!post.published) {
      return 'draft';
    }
    return 'published';
  }

}
