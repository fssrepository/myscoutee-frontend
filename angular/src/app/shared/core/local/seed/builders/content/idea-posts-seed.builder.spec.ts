import datingArticles from '../../data/dating-articles.json';
import workArticles from '../../data/work-articles.json';
import communityArticles from '../../data/community-articles.json';
import { SeedIdeaPostsBuilder } from './idea-posts-seed.builder';

describe('SeedIdeaPostsBuilder', () => {
  it('uses the same four configured Dating illustrations across languages', () => {
    const posts = SeedIdeaPostsBuilder.buildDefaultPosts().filter(post => !post.workspaceGroupId && post.featured);
    expect(posts).toHaveLength(16);
    expect(new Set(posts.map(post => post.imageUrl)).size).toBe(4);
    for (const post of posts) {
      expect(post.imageUrl).toMatch(/^assets\/articles\/[a-z0-9-]+\.webp$/);
      expect(post.imageUrl).toBe(posts.find(other => other.id === post.contentKey)?.imageUrl);
    }
  });

  it('embeds each primary image in the article detail HTML', () => {
    const posts = SeedIdeaPostsBuilder.buildDefaultPosts();

    expect(posts).toHaveLength(datingArticles.length + workArticles.length + communityArticles.length);
    for (const post of posts) {
      expect(post.imageUrl).toBeTruthy();
      expect(post.imageUrls).toContain(post.imageUrl);
      expect(post.contentHtml).toContain(post.imageUrl);
    }
  });

  it('retains the original date when it cannot be shifted and embeds an existing cover only once', () => {
    const existing = '<p>Intro</p><img src="assets/articles/cover.webp">';
    expect(SeedIdeaPostsBuilder['withPrimaryImage'](existing, 'assets/articles/cover.webp', 'Cover')).toBe(existing);
    expect(SeedIdeaPostsBuilder['rebaseSeedDateTime']('not a date')).toBe('not a date');
  });
});
