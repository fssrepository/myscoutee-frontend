import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { IDEA_POSTS_TABLE_NAME } from '../../../source/entity/content/idea-posts.entity';
import { SeedIdeaPostsBuilder } from '../../builders/content/idea-posts-seed.builder';
import { SeedIdeaPostsRepository } from './idea-posts-seed.repository';

describe('SeedIdeaPostsRepository', () => {
  it('updates stored placeholders once and preserves edited articles', async () => {
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    const seed = TestBed.inject(SeedIdeaPostsRepository);
    await seed.seedDefaults();
    const posts = () => db.read()[IDEA_POSTS_TABLE_NAME].byId;
    const [post, edited] = Object.values(posts()).filter(row => !row.workspaceGroupId && row.featured);
    const previous = SeedIdeaPostsBuilder.seedImageUrl(post.id);
    const custom = { ...edited, imageUrl: '/own.webp', imageUrls: ['/own.webp'], contentHtml: '<img src="/own.webp">' };
    db.write(state => ({
      ...state,
      [IDEA_POSTS_TABLE_NAME]: {
        ...state[IDEA_POSTS_TABLE_NAME],
        byId: {
          ...state[IDEA_POSTS_TABLE_NAME].byId,
          [post.id]: { ...post, imageUrl: previous, imageUrls: [previous], contentHtml: post.contentHtml.replace(post.imageUrl, previous) },
          [custom.id]: custom
        }
      }
    }));
    await db.flushToIndexedDb();
    expect(await seed.seedDefaults()).toBe(true);
    expect(posts()[post.id]).toEqual(post);
    expect(posts()[custom.id]).toEqual(custom);
    expect(await seed.seedDefaults()).toBe(false);
  });
});
