import { api } from './client';
import type { Post } from './types';

/** The three feeds: all posts, posts with an image or GIF, posts with a video. */
export type FeedKind = 'all' | 'images' | 'videos';

export interface FeedPage {
  posts: Post[];
  /** Only the `all` feed counts its posts. */
  totalPosts?: number;
}

/**
 * One page (from 1, 10 posts; fewer while posts are deleted) of the posts the current user may see. The API continues each page where this
 * user's previous page ended, so new posts don't shift a page; page 1 starts over.
 */
export function fetchFeedPage(kind: FeedKind, page: number, signal?: AbortSignal): Promise<FeedPage> {
  return api.get<FeedPage>(`/post/${kind}/${page}`, signal);
}

export async function fetchPost(postId: string, signal?: AbortSignal): Promise<Post> {
  const response = await api.get<{ post: Post }>(`/post/${encodeURIComponent(postId)}`, signal);
  return response.post;
}

/** Whether a post belongs in a feed: the same rule as the API's feeds. */
export function inFeed(kind: FeedKind, post: Pick<Post, 'imgId' | 'imgVersion' | 'gifUrl' | 'videoId'>): boolean {
  if (kind === 'images') {
    return !!((post.imgId && post.imgVersion) || post.gifUrl);
  }
  if (kind === 'videos') {
    return !!post.videoId;
  }
  return true;
}
