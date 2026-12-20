import { PostCache } from '@service/redis/post.cache';
import { postService } from '@service/db/post.service';
import { assertOwner } from '@global/helpers/ownership';

const postCache: PostCache = new PostCache();

// Only a post's author may change or delete it. Reads the author from the cache, then from Mongo.
export async function assertPostOwner(postId: string, currentUserId: string): Promise<void> {
  const ownerId: string | null = (await postCache.getPostOwnerFromCache(postId)) ?? (await postService.getPostOwner(postId));
  assertOwner(ownerId, currentUserId, 'Post');
}
