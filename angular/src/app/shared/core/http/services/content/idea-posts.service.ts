import { ideaPostAdminFilter, ideaPostContentKey } from '../../../contracts/content/publishing.interface';
import { WorkspaceHelpContent } from '../../../base/builders/help/workspace-help-center-content.builder';
import { requestWithAbort } from '@fssrepository/myscoutee-base/app/shared/core/http/request-lifecycle';
import { normalizeImageDetails } from '../../../contracts/media/image-gallery.interface';
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

import { environment } from '../../../../../../environments/environment';
import type { IdeaPostAdminCountsDto, IdeaPostAdminPageQueryDto, IdeaPostAdminPageResultDto, IdeaPostDto, IdeaPostPublicPageQueryDto, IdeaPostPublicPageResultDto, IdeaPostSaveRequestDto } from '../../../contracts/content/publishing.interface';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';

const ADMIN_IDEAS_ROUTE = '/admin/ideas';

// The XHR transport needs an explicit revalidation header for the service worker.
export function landingContentOptions(lang: string, groupId?: string | null) {
  return {
    headers: { 'Cache-Control': 'no-cache' },
    // Omit the selector for the app default. An empty value explicitly requests Dating.
    params: { lang, ...(groupId === undefined ? {} : { groupId: groupId ?? '' }) }
  };
}

@Injectable({
  providedIn: 'root'
})
export class HttpIdeaPostsService {
  private readonly http = inject(HttpClient);
  private readonly routeDelay = inject(RouteDelayService);
  private readonly apiBaseUrl = environment.apiBaseUrl ?? '/api';

  async loadPublishedPosts(lang?: string | null, groupId?: string | null): Promise<IdeaPostDto[]> {
    const requestLang = this.requestLang(lang);
    const response = await this.http
      .get<{ ideas?: Array<Partial<IdeaPostDto>> | null } | null>(`${this.apiBaseUrl}/landing/content`, landingContentOptions(requestLang, groupId))
      .toPromise();
    return this.normalizePosts(response?.ideas);
  }

  async loadPublishedPostsPage(
    lang: string | null | undefined,
    query: IdeaPostPublicPageQueryDto = {},
    signal?: AbortSignal
  ): Promise<IdeaPostPublicPageResultDto> {
    const pageSize = Math.max(1, Math.min(50, Math.trunc(Number(query.pageSize) || 10)));
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const params: Record<string, string> = {
      lang: this.requestLang(lang),
      page: String(page),
      pageSize: String(pageSize),
      ...(query.contentKey ? { contentKey: query.contentKey } : {}),
      ...(query.groupId ? { groupId: query.groupId } : {})
    };
    const cursor = `${query.cursor ?? ''}`.trim();
    if (cursor) {
      params['cursor'] = cursor;
    }
    const response = await requestWithAbort(
      this.http.get<Array<Partial<IdeaPostDto>> | Partial<IdeaPostPublicPageResultDto> | null>(
        `${this.apiBaseUrl}/landing/articles`,
        { params }
      ),
      signal
    );
    return this.normalizePublicPage(response);
  }

  async loadAdminPosts(adminUserId: string, lang = 'en'): Promise<IdeaPostDto[]> {
    const params: Record<string, string> = { lang: WorkspaceHelpContent.normalizeLang(lang) };
    if (adminUserId.trim()) {
      params['adminUserId'] = adminUserId.trim();
    }
    const response = await this.routeDelay.withRequestTimeout(ADMIN_IDEAS_ROUTE, this.http
      .get<Array<Partial<IdeaPostDto>> | null>(`${this.apiBaseUrl}/admin/ideas`, {
        params
      })
      .toPromise(), 'Article request timed out.');
    return this.normalizePosts(response);
  }

  async loadAdminPostsPage(
    adminUserId: string,
    lang = 'en',
    query: IdeaPostAdminPageQueryDto = {}
  ): Promise<IdeaPostAdminPageResultDto> {
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 10));
    const params: Record<string, string> = {
      lang: WorkspaceHelpContent.normalizeLang(lang),
      status: ideaPostAdminFilter(query.status),
      pageSize: String(pageSize)
    };
    if (adminUserId.trim()) {
      params['adminUserId'] = adminUserId.trim();
    }
    const cursor = `${query.cursor ?? ''}`.trim();
    if (cursor) {
      params['cursor'] = cursor;
    }
    const response = await this.routeDelay.withRequestTimeout(ADMIN_IDEAS_ROUTE, this.http
      .get<Array<Partial<IdeaPostDto>> | Partial<IdeaPostAdminPageResultDto> | null>(`${this.apiBaseUrl}/admin/ideas`, {
        params
      })
      .toPromise(), 'Article request timed out.');
    return this.normalizeAdminPage(response);
  }

  async savePost(request: IdeaPostSaveRequestDto): Promise<IdeaPostDto> {
    const response = await this.routeDelay.withRequestTimeout(ADMIN_IDEAS_ROUTE, this.http
      .post<Partial<IdeaPostDto> | null>(`${this.apiBaseUrl}/admin/ideas`, request)
      .toPromise(), 'Article save timed out.');
    const post = this.normalizePost(response);
    if (!post) {
      throw new Error('Idea post could not be saved.');
    }
    return post;
  }

  async deletePost(postId: string, actorUserId: string): Promise<IdeaPostDto> {
    const response = await this.routeDelay.withRequestTimeout(ADMIN_IDEAS_ROUTE, this.http
      .request<Partial<IdeaPostDto> | null>(
        'delete',
        `${this.apiBaseUrl}/admin/ideas/${encodeURIComponent(postId)}`,
        { body: { actorUserId } }
      )
      .toPromise(), 'Article delete timed out.');
    const post = this.normalizePost(response);
    if (!post) {
      throw new Error('Idea post could not be moved to trash.');
    }
    return post;
  }

  async restorePost(postId: string, actorUserId: string): Promise<IdeaPostDto> {
    const response = await this.routeDelay.withRequestTimeout(ADMIN_IDEAS_ROUTE, this.http
      .post<Partial<IdeaPostDto> | null>(
        `${this.apiBaseUrl}/admin/ideas/${encodeURIComponent(postId)}/restore`,
        { actorUserId }
      )
      .toPromise(), 'Article restore timed out.');
    const post = this.normalizePost(response);
    if (!post) {
      throw new Error('Idea post could not be restored.');
    }
    return post;
  }

  normalizePosts(value: Array<Partial<IdeaPostDto>> | null | undefined): IdeaPostDto[] {
    return (Array.isArray(value) ? value : [])
      .map(post => this.normalizePost(post))
      .filter((post): post is IdeaPostDto => Boolean(post))
      .sort((left, right) => this.sortValue(right) - this.sortValue(left));
  }

  normalizePost(value: Partial<IdeaPostDto> | null | undefined): IdeaPostDto | null {
    const id = `${value?.id ?? ''}`.trim();
    const title = `${value?.title ?? ''}`.trim();
    const contentHtml = `${value?.contentHtml ?? ''}`.trim();
    if (!id || !title || !contentHtml) {
      return null;
    }
    const imageUrls = Array.from(new Set(
      (Array.isArray(value?.imageUrls) ? value.imageUrls : [])
        .map(imageUrl => `${imageUrl ?? ''}`.trim())
        .filter(Boolean)
    ));
    const imageUrl = `${value?.imageUrl ?? ''}`.trim() || imageUrls[0] || '';
    if (imageUrl && !imageUrls.includes(imageUrl)) {
      imageUrls.unshift(imageUrl);
    }
    return {
      id,
      workspaceGroupId: value?.workspaceGroupId ?? null,
      contentKey: ideaPostContentKey(id, value?.contentKey),
      lang: WorkspaceHelpContent.normalizeLang(value?.lang),
      languageLabel: value?.languageLabel?.trim() || WorkspaceHelpContent.languageLabel(value?.lang),
      title,
      excerpt: `${value?.excerpt ?? ''}`.trim() || this.excerptFromHtml(contentHtml),
      contentHtml,
      imageUrl,
      imageUrls,
      imageDetails: normalizeImageDetails(value?.imageDetails, imageUrls),
      featured: value?.featured === true,
      published: value?.published !== false,
      trashed: value?.trashed === true,
      trashedAtIso: `${value?.trashedAtIso ?? ''}`.trim(),
      trashedByUserId: `${value?.trashedByUserId ?? ''}`.trim(),
      submittedAtIso: `${value?.submittedAtIso ?? value?.updatedAtIso ?? value?.createdAtIso ?? ''}`.trim(),
      createdAtIso: `${value?.createdAtIso ?? ''}`.trim(),
      createdByUserId: `${value?.createdByUserId ?? ''}`.trim(),
      updatedAtIso: `${value?.updatedAtIso ?? value?.createdAtIso ?? ''}`.trim(),
      updatedByUserId: `${value?.updatedByUserId ?? value?.createdByUserId ?? ''}`.trim()
    };
  }

  private normalizePublicPage(
    value: Array<Partial<IdeaPostDto>> | Partial<IdeaPostPublicPageResultDto> | null | undefined
  ): IdeaPostPublicPageResultDto {
    if (Array.isArray(value)) {
      const records = this.normalizePosts(value);
      return {
        records,
        total: records.length,
        nextCursor: null
      };
    }
    const records = this.normalizePosts(Array.isArray(value?.records) ? value.records : []);
    const explicitTotal = Math.trunc(Number(value?.total));
    return {
      records,
      total: Number.isFinite(explicitTotal) && explicitTotal >= 0 ? explicitTotal : records.length,
      nextCursor: typeof value?.nextCursor === 'string' && value.nextCursor.trim().length > 0
        ? value.nextCursor.trim()
        : null
    };
  }

  private normalizeAdminPage(
    value: Array<Partial<IdeaPostDto>> | Partial<IdeaPostAdminPageResultDto> | null | undefined
  ): IdeaPostAdminPageResultDto {
    const page = this.normalizePublicPage(value);
    const counts = Array.isArray(value) ? undefined : value?.counts;
    return { ...page, counts: this.normalizeCounts(counts, page.records) };
  }

  private normalizeCounts(
    value: Partial<IdeaPostAdminCountsDto> | null | undefined,
    records: readonly IdeaPostDto[]
  ): IdeaPostAdminCountsDto {
    // Older responses omit some counters. Count the page at most once and only on a miss.
    let fallback: IdeaPostAdminCountsDto | undefined;
    const count = (key: keyof IdeaPostAdminCountsDto): number => {
      const parsed = Math.trunc(Number(value?.[key]));
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
      fallback ??= records.reduce((counts, post) => {
        if (post.trashed) {
          counts.trashed++;
        } else {
          counts.all++;
          if (post.featured) counts.featured++;
          if (post.published) counts.published++;
          else counts.drafts++;
        }
        return counts;
      }, { all: 0, featured: 0, published: 0, drafts: 0, trashed: 0 });
      return fallback[key];
    };
    return {
      all: count('all'), featured: count('featured'), published: count('published'),
      drafts: count('drafts'), trashed: count('trashed')
    };
  }

  private excerptFromHtml(value: string): string {
    const text = value.replace(/<[^<>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    return text.length <= 180 ? text : `${text.slice(0, 179).trim()}...`;
  }

  private requestLang(lang?: string | null): string {
    return WorkspaceHelpContent.normalizeRequestLanguage(lang) || WorkspaceHelpContent.browserLanguage();
  }

  private sortValue(post: Pick<IdeaPostDto, 'submittedAtIso' | 'updatedAtIso' | 'createdAtIso'>): number {
    const parsed = Date.parse(post.submittedAtIso || post.updatedAtIso || post.createdAtIso || '');
    return Number.isFinite(parsed) ? parsed : 0;
  }
}
