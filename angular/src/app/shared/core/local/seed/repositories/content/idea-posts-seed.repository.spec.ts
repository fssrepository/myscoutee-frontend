import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { IDEA_POSTS_TABLE_NAME } from '../../../source/entity/content/idea-posts.entity';
import { SeedIdeaPostsBuilder } from '../../builders/content/idea-posts-seed.builder';
import { SeedIdeaPostsRepository } from './idea-posts-seed.repository';

describe('SeedIdeaPostsRepository', () => {
  // The v1.6.0 Hungarian article after the v1.6.1 placeholder cover upgrade.
  const id = 'idea-social-first-dating-hu';
  const original = {
    title: "Találkozzatok közös programon keresztül",
    excerpt: "Egy esemény vagy csoportos csevegés világos, közös témát ad az első üzenethez.",
    contentHtml: "<p>Egy idegennel nehéz lehet személyes beszélgetést kezdeni. Egy esemény konkrét témát ad a bemutatkozáshoz: lehet séta, társasjáték, sport vagy más kisebb helyi program.</p>\n          <p>A résztvevők az üres csevegőablak helyett a tervről, az időpontról és a helyszínről kérdezhetnek. Ha az esemény beállításai engedik, azt is láthatják, kik vesznek részt, mielőtt csatlakoznak.</p>\n<figure><img src=\"assets/articles/idea-social-first-dating.webp\" alt=\"Találkozzatok közös programon keresztül\"></figure>"
  };

  afterEach(() => vi.restoreAllMocks());

  it('updates only the shipped text once and retains dates and local edits', async () => {
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    const seed = TestBed.inject(SeedIdeaPostsRepository);
    await seed.seedDefaults();
    const read = () => db.read()[IDEA_POSTS_TABLE_NAME].byId[id];
    const current = read();
    const build = vi.spyOn(SeedIdeaPostsBuilder, 'buildDefaultPosts').mockReturnValue([current]);
    const previous = { ...current, ...original };
    const replace = (post: typeof current) => db.write(state => ({
      ...state,
      [IDEA_POSTS_TABLE_NAME]: {
        ...state[IDEA_POSTS_TABLE_NAME],
        byId: { ...state[IDEA_POSTS_TABLE_NAME].byId, [id]: post }
      }
    }));
    replace(previous);
    expect(await seed.seedDefaults()).toBe(true);
    expect(read()).toEqual(current);
    expect(await seed.seedDefaults()).toBe(false);

    expect(build).toHaveBeenCalledTimes(1);

    for (const change of [
      { title: 'Edited' }, { excerpt: 'My excerpt' }, { contentHtml: '<p>My text</p>' },
      { updatedByUserId: 'editor' }, { trashed: true }, { published: false }, { featured: false },
      { imageUrl: '/own.webp', imageUrls: ['/own.webp'] }, { imageUrls: [current.imageUrl, '/other.webp'] }
    ]) {
      const edited = { ...previous, ...change };
      replace(edited);
      expect(await seed.seedDefaults()).toBe(false);
      expect(read()).toEqual(edited);
    }

    for (const unavailable of [{}, { subtle: { digest: vi.fn().mockRejectedValue(new Error('Unavailable')) } }]) {
      replace(previous);
      vi.stubGlobal('crypto', unavailable);
      try {
        expect(await seed.seedDefaults()).toBe(false);
        expect(read()).toEqual(previous);
      } finally { vi.unstubAllGlobals(); }
    }

    const placeholder = SeedIdeaPostsBuilder.seedImageUrl(id);
    replace({
      ...previous, imageUrl: placeholder, imageUrls: [placeholder],
      contentHtml: previous.contentHtml.replace(previous.imageUrl, placeholder)
    });
    const updates = await Promise.all([seed.seedDefaults(), seed.seedDefaults()]);
    expect(updates.sort()).toEqual([false, true]);
    expect(read()).toEqual(current);
  });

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
