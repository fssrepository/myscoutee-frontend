import { IDEA_POSTS_TABLE_NAME } from '../../../source/entity/content/idea-posts.entity';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { IdeaPostDto } from '../../../../contracts/content/publishing.interface';

import { SeedIdeaPostsBuilder } from '../../builders/content/idea-posts-seed.builder';

@Injectable({
  providedIn: 'root'
})
export class SeedIdeaPostsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  async seedDefaults(): Promise<boolean> {
    await this.memoryDb.whenReady();
    const table = this.memoryDb.read()[IDEA_POSTS_TABLE_NAME];
    const defaultPosts = SeedIdeaPostsBuilder.buildDefaultPosts();
    const changes: IdeaPostDto[] = [];
    for (const post of defaultPosts) {
      const current = table.byId[post.id];
      if (!current) {
        changes.push(post);
      } else if (current.updatedByUserId === 'system' && current.imageUrl !== post.imageUrl
        && current.imageUrls.length === 1 && current.imageUrls[0] === current.imageUrl
        && current.imageUrl === SeedIdeaPostsBuilder.seedImageUrl(post.id)
        && current.contentHtml.includes(current.imageUrl)) {
        // Upgrade only the generated placeholder in a previously seeded article.
        changes.push({
          ...current, imageUrl: post.imageUrl, imageUrls: post.imageUrls,
          contentHtml: current.contentHtml.replaceAll(current.imageUrl, post.imageUrl)
        });
      }
    }
    if (changes.length === 0 && table.seeded === true) {
      return false;
    }

    this.memoryDb.write(state => ({
      ...state,
      [IDEA_POSTS_TABLE_NAME]: {
        seeded: true,
        byId: {
          ...state[IDEA_POSTS_TABLE_NAME].byId,
          ...Object.fromEntries(changes.map(post => [post.id, this.clonePost(post)]))
        },
        ids: [...new Set([
          ...state[IDEA_POSTS_TABLE_NAME].ids,
          ...changes.map(post => post.id)
        ])]
      }
    }));
    await this.memoryDb.flushToIndexedDb();
    return true;
  }

  private clonePost(post: IdeaPostDto): IdeaPostDto {
    return {
      ...post,
      imageUrls: [...post.imageUrls]
    };
  }
}
