import { IDEA_POSTS_TABLE_NAME, type IdeaPostsTable } from '../../../source/entity/content/idea-posts.entity';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { IdeaPostDto } from '../../../../contracts/content/publishing.interface';

import previousText from '../../data/article-text-1.6.0.json';
import { SeedIdeaPostsBuilder } from '../../builders/content/idea-posts-seed.builder';

@Injectable({
  providedIn: 'root'
})
export class SeedIdeaPostsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private readonly checked = new WeakSet<IdeaPostsTable>();

  async seedDefaults(): Promise<boolean> {
    await this.memoryDb.whenReady();
    const table = this.memoryDb.read()[IDEA_POSTS_TABLE_NAME];
    if (this.checked.has(table)) return false;
    const defaultPosts = SeedIdeaPostsBuilder.buildDefaultPosts();
    const changes = new Map<string, IdeaPostDto>();
    const addedIds: string[] = [];
    const checks: Promise<void>[] = [];
    for (const post of defaultPosts) {
      const current = table.byId[post.id];
      if (!current) {
        addedIds.push(post.id);
        changes.set(post.id, this.clonePost(post));
        continue;
      }
      if (current.updatedByUserId !== 'system' || current.imageUrls.length !== 1 || current.imageUrls[0] !== current.imageUrl) {
        continue;
      }
      let next = current;
      if (current.imageUrl !== post.imageUrl) {
        if (current.imageUrl !== SeedIdeaPostsBuilder.seedImageUrl(post.id) || !current.contentHtml.includes(current.imageUrl)) {
          continue;
        }
        next = {
          ...current, imageUrl: post.imageUrl, imageUrls: post.imageUrls,
          contentHtml: current.contentHtml.replaceAll(current.imageUrl, post.imageUrl)
        };
      }
      if (next !== current) changes.set(post.id, next);
      if (next.published && next.featured && !next.trashed
        && (next.title !== post.title || next.excerpt !== post.excerpt || next.contentHtml !== post.contentHtml)) {
        checks.push(this.isOriginalText(next).then(original => {
          if (original) {
            changes.set(post.id, { ...next, title: post.title, excerpt: post.excerpt, contentHtml: post.contentHtml });
          }
        }));
      }
    }
    if (checks.length) await Promise.all(checks);
    // A concurrent edit or another initializer may have completed during the digest.
    if (this.memoryDb.read()[IDEA_POSTS_TABLE_NAME] !== table) return this.seedDefaults();
    if (changes.size === 0 && table.seeded === true) {
      this.checked.add(table);
      return false;
    }

    this.memoryDb.write(state => ({
      ...state,
      [IDEA_POSTS_TABLE_NAME]: {
        seeded: true,
        byId: { ...table.byId, ...Object.fromEntries(changes) },
        ids: addedIds.length ? [...new Set([...table.ids, ...addedIds])] : table.ids
      }
    }));
    const updated = this.memoryDb.read()[IDEA_POSTS_TABLE_NAME];
    await this.memoryDb.flushToIndexedDb();
    this.checked.add(updated);
    return true;
  }

  private async isOriginalText({ id, title, excerpt, contentHtml }: IdeaPostDto): Promise<boolean> {
    // Match the 1.6.1 migration using the Angular v1.6.0 text after the cover upgrade.
    const expected = (previousText as Record<string, string>)[id];
    if (!expected || !globalThis.crypto?.subtle) return false;
    const bytes = new TextEncoder().encode(JSON.stringify([title, excerpt, contentHtml]));
    const digest = await crypto.subtle.digest('SHA-256', bytes).catch(() => null);
    if (!digest) return false;
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') === expected;
  }

  private clonePost(post: IdeaPostDto): IdeaPostDto {
    return {
      ...post,
      imageUrls: [...post.imageUrls]
    };
  }
}
