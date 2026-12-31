import { partitionPoint } from '../../../common/record-collection';
import SUPPORTED_CONTENT_LANGUAGES from '../../../../common/content-languages.json';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { IDEA_POSTS_TABLE_NAME } from '../../entity/content/idea-posts.entity';
import type { IdeaPostsTable } from '../../entity/content/idea-posts.entity';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import {
  ideaPostAdminFilter, ideaPostContentKey, type IdeaPostAdminFilter,
  type IdeaPostAdminPageQueryDto, type IdeaPostDto, type IdeaPostPublicPageQueryDto
} from '../../../../contracts/content/publishing.interface';
import type {
  LocalIdeaPostAdminRecordPage,
  LocalIdeaPostRecordPage
} from '../../mappers';

const ARTICLE_LANGUAGES = new Set(SUPPORTED_CONTENT_LANGUAGES.map(item => item.lang));

interface IdeaPostAdminCursor {
  id: string;
  submittedAtMs: number;
}
interface ArticleIndex extends Record<IdeaPostAdminFilter, IdeaPostDto[]> {
  snapshot: IdeaPostDto[];
  preview: IdeaPostDto[];
  byContentKey: Map<string, IdeaPostDto>;
}

@Injectable({
  providedIn: 'root'
})
export class LocalIdeaPostsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private readonly indexes = new WeakMap<IdeaPostsTable, Map<string, ArticleIndex>>();

  async whenReady(): Promise<void> {
    await this.memoryDb.whenReady();
  }

  readTable(): IdeaPostsTable {
    return this.memoryDb.read()[IDEA_POSTS_TABLE_NAME];
  }

  createPostId(): string {
    return `idea-${Date.now().toString(36)}-${secureRandomUuid()}`;
  }

  savePostSnapshot(record: IdeaPostDto): IdeaPostDto {
    let saved = record;
    this.updateTable(table => {
      const existing = table.byId[record.id];
      saved = existing
        ? {
            ...record,
            submittedAtIso: record.submittedAtIso || existing.submittedAtIso || record.updatedAtIso,
            createdAtIso: existing.createdAtIso || record.createdAtIso,
            createdByUserId: existing.createdByUserId || record.createdByUserId
          }
        : {
            ...record,
            submittedAtIso: record.submittedAtIso || record.updatedAtIso
          };
      return {
        ...table,
        seeded: true,
        byId: {
          ...table.byId,
          [saved.id]: saved
        },
        ids: existing ? table.ids : [...table.ids, saved.id]
      };
    });
    return saved;
  }

  async flushToIndexedDb(): Promise<void> {
    await this.persist();
  }

  queryPublishedPostPage(
    lang: string,
    query: IdeaPostPublicPageQueryDto = {}
  ): LocalIdeaPostRecordPage {
    const requestedLang = this.normalizeLang(lang);
    const cursor = this.pageCursor(query.cursor, requestedLang);
    const effectiveLang = cursor?.lang ?? requestedLang;
    const index = this.articleIndex(effectiveLang, query.groupId);
    const records = index.published;
    if (query.contentKey) {
      const match = index.byContentKey.get(query.contentKey);
      return { records: match ? [match] : [], total: match ? 1 : 0, nextCursor: null };
    }
    const pageSize = Math.max(1, Math.min(50, Math.trunc(Number(query.pageSize) || 10)));
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const startIndex = Math.min(records.length, cursor?.offset ?? page * pageSize);
    const endIndex = Math.min(records.length, startIndex + pageSize);
    return {
      records: records.slice(startIndex, endIndex),
      total: records.length,
      nextCursor: endIndex < records.length ? `${effectiveLang}:${endIndex}` : null
    };
  }

  queryAdminPostPage(
    lang: string,
    query: IdeaPostAdminPageQueryDto = {},
    groupId: string | null = null
  ): LocalIdeaPostAdminRecordPage {
    const index = this.articleIndex(this.normalizeLang(lang), groupId);
    const filtered = index[ideaPostAdminFilter(query.status)];
    const cursor = this.parseAdminCursor(query.cursor);
    const start = cursor ? partitionPoint(filtered, post => this.compareAdminPostToCursor(post, cursor) <= 0) : 0;
    const limit = Math.max(1, Math.trunc(Number(query.pageSize) || 10));
    const records = filtered.slice(start, start + limit);
    return {
      records,
      total: filtered.length,
      nextCursor: start + records.length < filtered.length
        ? this.serializeAdminCursor(this.buildAdminCursor(records[records.length - 1]))
        : null,
      counts: {
        all: index.all.length, published: index.published.length, drafts: index.drafts.length,
        featured: index.featured.length, trashed: index.trashed.length
      }
    };
  }

  articleSnapshot(lang: string, groupId: string | null, publishedOnly: boolean): readonly IdeaPostDto[] {
    const index = this.articleIndex(this.normalizeLang(lang), groupId);
    return publishedOnly ? index.published : index.snapshot;
  }

  queryPublishedFeaturedPostPreview(
    lang: string,
    limit = 8,
    groupId: string | null = null
  ): LocalIdeaPostRecordPage {
    const index = this.articleIndex(this.normalizeLang(lang), groupId);
    const normalizedLimit = Math.max(1, Math.trunc(Number(limit) || 8));
    return {
      records: index.preview.slice(0, normalizedLimit),
      total: index.published.length,
      nextCursor: null
    };
  }

  updateTable(mutator: (table: IdeaPostsTable) => IdeaPostsTable): void {
    this.memoryDb.write(state => ({
      ...state,
      [IDEA_POSTS_TABLE_NAME]: mutator(state[IDEA_POSTS_TABLE_NAME])
    }));
  }

  async updateTableAndPersist(mutator: (table: IdeaPostsTable) => IdeaPostsTable): Promise<void> {
    this.updateTable(mutator);
    await this.persist();
  }

  private async persist(): Promise<void> {
    await this.memoryDb.flushToIndexedDb();
  }

  private articleIndex(lang: string, groupId: string | null = null): ArticleIndex {
    // The local store replaces a table on write. Reuse its ordered lists only within that snapshot.
    const table = this.readTable();
    let scopes = this.indexes.get(table);
    if (!scopes) {
      scopes = new Map();
      this.indexes.set(table, scopes);
    }
    const key = groupId === null ? lang : lang + ':' + groupId;
    const cached = scopes.get(key);
    if (cached) return cached;
    const snapshot: IdeaPostDto[] = [];
    table.ids.forEach(id => {
      const post = table.byId[id];
      if (post && (post.workspaceGroupId ?? null) === groupId && this.supportedLang(post.lang) === lang) {
        snapshot.push(post);
      }
    });
    snapshot.sort((left, right) => this.compareAdminPosts(left, right));
    const index: ArticleIndex = {
      snapshot, all: [], featured: [], published: [], drafts: [], trashed: [], preview: [], byContentKey: new Map()
    };
    snapshot.forEach(post => {
      if (post.trashed) {
        index.trashed.push(post);
        return;
      }
      index.all.push(post);
      if (post.featured) index.featured.push(post);
      if (!post.published) {
        index.drafts.push(post);
        return;
      }
      index.published.push(post);
      if (post.featured) index.preview.push(post);
      const contentKey = ideaPostContentKey(post.id, post.contentKey);
      if (!index.byContentKey.has(contentKey)) index.byContentKey.set(contentKey, post);
    });
    scopes.set(key, index);
    return index;
  }

  // A saved cursor can outlive its row. Seek by the same descending date and ID as the list.
  private compareAdminPosts(left: IdeaPostDto, right: IdeaPostDto): number {
    const dateOrder = this.sortValue(right) - this.sortValue(left);
    return dateOrder || right.id.localeCompare(left.id);
  }

  private compareAdminPostToCursor(post: IdeaPostDto, cursor: IdeaPostAdminCursor): number {
    const dateOrder = cursor.submittedAtMs - this.sortValue(post);
    return dateOrder || cursor.id.localeCompare(post.id);
  }

  private buildAdminCursor(post: IdeaPostDto): IdeaPostAdminCursor {
    return {
      id: post.id,
      submittedAtMs: this.sortValue(post)
    };
  }

  private serializeAdminCursor(cursor: IdeaPostAdminCursor): string {
    return JSON.stringify(cursor);
  }

  private parseAdminCursor(value: string | null | undefined): IdeaPostAdminCursor | null {
    const normalized = value?.trim() ?? '';
    if (!normalized) {
      return null;
    }
    try {
      const parsed = JSON.parse(normalized) as Partial<IdeaPostAdminCursor>;
      if (typeof parsed.id !== 'string' || !parsed.id.trim() || !Number.isFinite(parsed.submittedAtMs)) {
        return null;
      }
      return {
        id: parsed.id.trim(),
        submittedAtMs: Math.trunc(Number(parsed.submittedAtMs))
      };
    } catch {
      return null;
    }
  }

  private sortValue(post: Pick<IdeaPostDto, 'submittedAtIso' | 'updatedAtIso' | 'createdAtIso'>): number {
    const parsed = Date.parse(post.submittedAtIso || post.updatedAtIso || post.createdAtIso || '');
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private pageCursor(
    cursor: string | null | undefined,
    requestedLang: string
  ): { lang: string; offset: number } | null {
    const normalized = `${cursor ?? ''}`.trim();
    if (!normalized) {
      return null;
    }
    const separatorIndex = normalized.indexOf(':');
    const cursorLang = separatorIndex > 0
      ? this.supportedLang(normalized.slice(0, separatorIndex))
      : requestedLang;
    if (!cursorLang) {
      return null;
    }
    const offsetValue = separatorIndex > 0 ? normalized.slice(separatorIndex + 1) : normalized;
    const offset = Math.trunc(Number(offsetValue));
    const sameLanguage = cursorLang === requestedLang;
    const englishFallback = requestedLang !== 'en' && cursorLang === 'en';
    if (!Number.isFinite(offset) || offset < 0 || (!sameLanguage && !englishFallback)) {
      return null;
    }
    return { lang: cursorLang, offset };
  }

  private normalizeLang(lang: string | null | undefined): string {
    return this.supportedLang(lang) ?? 'en';
  }

  private supportedLang(lang: string | null | undefined): string | null {
    const normalized = `${lang ?? ''}`.trim().toLowerCase().split('-')[0];
    return ARTICLE_LANGUAGES.has(normalized) ? normalized : null;
  }
}
