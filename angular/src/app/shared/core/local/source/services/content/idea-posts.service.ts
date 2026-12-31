import { WorkspaceHelpContent } from '../../../../base/builders/help/workspace-help-center-content.builder';
import SUPPORTED_CONTENT_LANGUAGES from '../../../../common/content-languages.json';
import { WorkspaceUsersRepository } from "../../repositories/accounts/workspace-users.repository";
import type { IdeaPostsTable } from '../../entity/content/idea-posts.entity';
import { Injectable, inject } from '@angular/core';

import type { IdeaPostAdminPageQueryDto, IdeaPostAdminPageResultDto, IdeaPostDto, IdeaPostPublicPageQueryDto, IdeaPostPublicPageResultDto, IdeaPostSaveRequestDto } from '../../../../contracts/content/publishing.interface';

import { LocalIdeaPostsRepository } from '../../repositories/content/idea-posts.repository';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { LocalIdeaPostsMapper } from '../../mappers';

@Injectable({
  providedIn: 'root'
})
export class LocalIdeaPostsService {
  private readonly users = inject(WorkspaceUsersRepository);
  private groupId(actorId: string) { return this.users.queryUserById(actorId)?.workspaceGroupId ?? null; }
  private static readonly ADMIN_IDEAS_ROUTE = '/admin/ideas';
  private static readonly PUBLIC_IDEAS_ROUTE = '/landing/articles';
  private static readonly LANDING_FEATURED_PREVIEW_LIMIT = 8;
  private readonly ideaPostsRepository = inject(LocalIdeaPostsRepository);
  private readonly routeDelay = inject(RouteDelayService);

  async loadPublishedPosts(lang?: string | null, groupId: string | null = null): Promise<IdeaPostDto[]> {
    await this.ideaPostsRepository.whenReady();
    const language = this.requestContentLang(lang);
    let posts = this.ideaPostsRepository.articleSnapshot(language, groupId, true);
    if (!posts.length && language !== 'en') posts = this.ideaPostsRepository.articleSnapshot('en', groupId, true);
    return LocalIdeaPostsMapper.toDtoList(posts);
  }

  async loadPublishedPostsPage(
    lang: string | null | undefined,
    query: IdeaPostPublicPageQueryDto = {},
    signal?: AbortSignal
  ): Promise<IdeaPostPublicPageResultDto> {
    signal?.throwIfAborted();
    const [, response] = await Promise.all([
      this.routeDelay.waitForRouteDelay(LocalIdeaPostsService.PUBLIC_IDEAS_ROUTE, signal),
      (async (): Promise<IdeaPostPublicPageResultDto> => {
        await this.ideaPostsRepository.whenReady();
        const language = this.requestContentLang(lang);
        let page = this.ideaPostsRepository.queryPublishedPostPage(language, query);
        if (!query.contentKey && page.total === 0 && language !== 'en') {
          page = this.ideaPostsRepository.queryPublishedPostPage('en', query);
        }
        return LocalIdeaPostsMapper.toDtoPage(page);
      })()
    ]);
    signal?.throwIfAborted();
    return response;
  }

  async loadPublishedFeaturedPostPreview(
    lang?: string | null,
    groupId: string | null = null
  ): Promise<IdeaPostPublicPageResultDto> {
    await this.ideaPostsRepository.whenReady();
    const language = this.requestContentLang(lang);
    let preview = this.ideaPostsRepository.queryPublishedFeaturedPostPreview(
      language,
      LocalIdeaPostsService.LANDING_FEATURED_PREVIEW_LIMIT,
      groupId
    );
    if (preview.total === 0 && language !== 'en') {
      preview = this.ideaPostsRepository.queryPublishedFeaturedPostPreview(
        'en',
        LocalIdeaPostsService.LANDING_FEATURED_PREVIEW_LIMIT,
        groupId
      );
    }
    return LocalIdeaPostsMapper.toDtoPage(preview);
  }

  async loadAdminPosts(adminUserId = '', lang = 'en'): Promise<IdeaPostDto[]> {
    const [, response] = await Promise.all([
      this.routeDelay.waitForRouteDelay(LocalIdeaPostsService.ADMIN_IDEAS_ROUTE),
      (async (): Promise<IdeaPostDto[]> => {
        await this.ideaPostsRepository.whenReady();
        const language = this.normalizeLang(lang);
        const posts = this.ideaPostsRepository.articleSnapshot(language, this.groupId(adminUserId), false);
        return LocalIdeaPostsMapper.toDtoList(posts);
      })()
    ]);
    return response;
  }

  async loadAdminPostsPage(
    adminUserId = '',
    lang = 'en',
    query: IdeaPostAdminPageQueryDto = {}
  ): Promise<IdeaPostAdminPageResultDto> {
    const [, response] = await Promise.all([
      this.routeDelay.waitForRouteDelay(LocalIdeaPostsService.ADMIN_IDEAS_ROUTE),
      (async (): Promise<IdeaPostAdminPageResultDto> => {
        await this.ideaPostsRepository.whenReady();
        return LocalIdeaPostsMapper.toAdminDtoPage(
          this.ideaPostsRepository.queryAdminPostPage(this.normalizeLang(lang), query, this.groupId(adminUserId))
        );
      })()
    ]);
    return response;
  }

  async savePost(request: IdeaPostSaveRequestDto): Promise<IdeaPostDto> {
    const [, result] = await Promise.all([
      this.routeDelay.waitForRouteDelay(LocalIdeaPostsService.ADMIN_IDEAS_ROUTE),
      (async (): Promise<IdeaPostDto> => {
        await this.ideaPostsRepository.whenReady();
        const nowIso = new Date().toISOString();
        const groupId = this.groupId(request.actorUserId);
        const existing = request.id ? this.table().byId[request.id] : null;
        if (existing && (existing.workspaceGroupId ?? null) !== groupId) throw new Error('Forbidden');
        const record = LocalIdeaPostsMapper.toRecord(request, {
          id: request.id?.trim() || this.ideaPostsRepository.createPostId(),
          nowIso
        });
        record.workspaceGroupId = groupId;
        const saved = this.ideaPostsRepository.savePostSnapshot(record);
        await this.ideaPostsRepository.flushToIndexedDb();
        return LocalIdeaPostsMapper.toDto(saved);
      })()
    ]);
    return result;
  }

  async deletePost(postId: string, actorUserId = ''): Promise<IdeaPostDto> {
    await this.ideaPostsRepository.whenReady();
    const normalizedPostId = postId.trim();
    if (!normalizedPostId) {
      throw new Error('Article id is required.');
    }
    const nowIso = new Date().toISOString();
    const actor = actorUserId.trim() || 'admin';
    let trashed: IdeaPostDto | null = null;
    await Promise.all([
      this.ideaPostsRepository.updateTableAndPersist(table => {
        const post = table.byId[normalizedPostId];
        if (!post) {
          return table;
        }
        if ((post.workspaceGroupId ?? null) !== this.groupId(actorUserId)) throw new Error('Forbidden');
        trashed = {
          ...LocalIdeaPostsMapper.toDto(post),
          featured: false,
          published: false,
          trashed: true,
          trashedAtIso: nowIso,
          trashedByUserId: actor,
          updatedAtIso: nowIso,
          updatedByUserId: actor
        };
        return {
          ...table,
          byId: {
            ...table.byId,
            [normalizedPostId]: trashed
          }
        };
      }),
      this.routeDelay.waitForRouteDelay(LocalIdeaPostsService.ADMIN_IDEAS_ROUTE)
    ]);
    if (!trashed) {
      throw new Error('Article could not be moved to trash.');
    }
    return this.clonePost(trashed);
  }

  async restorePost(postId: string, actorUserId = ''): Promise<IdeaPostDto> {
    await this.ideaPostsRepository.whenReady();
    const normalizedPostId = postId.trim();
    const nowIso = new Date().toISOString();
    const actor = actorUserId.trim() || 'admin';
    let restored: IdeaPostDto | null = null;
    await Promise.all([
      this.ideaPostsRepository.updateTableAndPersist(table => {
        const post = table.byId[normalizedPostId];
        if (!normalizedPostId || !post) {
          return table;
        }
        if ((post.workspaceGroupId ?? null) !== this.groupId(actorUserId)) throw new Error('Forbidden');
        restored = {
          ...LocalIdeaPostsMapper.toDto(post),
          featured: false,
          published: false,
          trashed: false,
          trashedAtIso: '',
          trashedByUserId: '',
          updatedAtIso: nowIso,
          updatedByUserId: actor
        };
        return {
          ...table,
          byId: {
            ...table.byId,
            [normalizedPostId]: restored
          }
        };
      }),
      this.routeDelay.waitForRouteDelay(LocalIdeaPostsService.ADMIN_IDEAS_ROUTE)
    ]);
    if (!restored) {
      throw new Error('Article could not be restored.');
    }
    return this.clonePost(restored);
  }

  private table(): IdeaPostsTable {
    return this.ideaPostsRepository.readTable();
  }

  private clonePost(post: IdeaPostDto): IdeaPostDto {
    return LocalIdeaPostsMapper.toDto(post);
  }

  private normalizeLang(lang: string | null | undefined): string {
    return WorkspaceHelpContent.normalizeLang(lang);
  }

  private requestContentLang(lang: string | null | undefined): string {
    return WorkspaceHelpContent.requestContentLanguage(lang, SUPPORTED_CONTENT_LANGUAGES);
  }
}
