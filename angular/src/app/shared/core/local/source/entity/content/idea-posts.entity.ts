import type { IdeaPostDto } from '../../../../contracts/content/publishing.interface';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';

export const IDEA_POSTS_TABLE_NAME = APP_INDEXED_DB_KEYS.ideaPosts;

export interface IdeaPostsTable {
  seeded: boolean;
  byId: Record<string, IdeaPostDto>;
  ids: string[];
}

export interface IdeaPostsMemorySchema {
  [IDEA_POSTS_TABLE_NAME]: IdeaPostsTable;
}
